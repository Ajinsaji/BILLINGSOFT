import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { getOutletId } from "../lib/outlet.js";
import { authenticate, type AuthRequest } from "../middleware/auth.js";

export const decisionSupportRouter = Router();
decisionSupportRouter.use(authenticate);

function toNum(v: unknown): number {
  if (typeof v === "number" && !isNaN(v)) return v;
  const n = Number(v);
  return isNaN(n) ? 0 : n;
}

export interface DecisionItem {
  id: string;
  title: string;
  detail: string;
  link?: string;
  priority?: "high" | "medium" | "low";
}

/**
 * GET /api/decision-support
 * Returns AI-driven "what to do" (recommends) and "what not to do" (warns) from live data.
 */
decisionSupportRouter.get("/", async (req: AuthRequest, res) => {
  const outletId = await getOutletId(req.user!.userId, req);
  if (!outletId) return res.status(400).json({ error: "No outlet assigned" });

  const user = await prisma.user.findUnique({
    where: { id: req.user!.userId },
    include: { company: { include: { outlets: true } } },
  });
  const outlets = user?.company?.outlets ?? [];
  const daysBack = 30;
  const from = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000);
  from.setHours(0, 0, 0, 0);

  const recommends: DecisionItem[] = [];
  const warns: DecisionItem[] = [];

  // --- High-demand products + stock (recommend: increase stock) ---
  const [movementAnalysis, inventoryForecastData, peakHoursData, cashRiskData, overdueInvoices, outletTrendsData] = await Promise.all([
    prisma.invoiceItem.findMany({
      where: {
        invoice: {
          outletId,
          status: { in: ["PAID", "PARTIAL"] },
          createdAt: { gte: from },
        },
      },
      include: { product: { select: { id: true, name: true } } },
    }),
    (async () => {
      const items = await prisma.invoiceItem.findMany({
        where: {
          invoice: { outletId, status: { in: ["PAID", "PARTIAL"] }, createdAt: { gte: from } },
        },
        select: { productId: true, quantity: true },
      });
      const products = await prisma.product.findMany({
        where: { outletId },
        select: { id: true, name: true, unit: true, lowStockThreshold: true },
      });
      const stockItems = await prisma.stockItem.findMany({
        where: { outletId },
        select: { productId: true, quantity: true },
      });
      const stockByProduct = new Map(stockItems.map((s) => [s.productId, s.quantity]));
      const consumed: Record<string, number> = {};
      for (const item of items) consumed[item.productId] = (consumed[item.productId] ?? 0) + item.quantity;
      return products.map((p) => {
        const currentStock = stockByProduct.get(p.productId) ?? 0;
        const totalConsumed = consumed[p.productId] ?? 0;
        const avgDaily = totalConsumed / Math.max(1, daysBack);
        const needed = Math.max(0, Math.ceil(avgDaily * 14 - currentStock));
        const lowThreshold = p.lowStockThreshold ?? 5;
        const suggestedOrder = needed > 0 ? needed : (currentStock <= lowThreshold ? lowThreshold - currentStock : 0);
        return { productId: p.id, name: p.name, unit: p.unit, currentStock, suggestedOrder, totalConsumed };
      });
    })(),
    (async () => {
      const invoices = await prisma.invoice.findMany({
        where: { outletId, status: { in: ["PAID", "PARTIAL"] }, createdAt: { gte: from } },
        select: { total: true, createdAt: true },
      });
      const byHour: Record<number, number> = {};
      for (let h = 0; h < 24; h++) byHour[h] = 0;
      for (const inv of invoices) {
        byHour[inv.createdAt.getHours()] += toNum(inv.total);
      }
      return Object.entries(byHour)
        .map(([h, sales]) => ({ hour: Number(h), sales }))
        .filter((x) => x.sales > 0)
        .sort((a, b) => b.sales - a.sales)
        .slice(0, 5);
    })(),
    (async () => {
      const [closings, edits] = await Promise.all([
        prisma.dailyClosing.findMany({
          where: { outletId, date: { gte: from } },
          select: { variance: true },
        }),
        prisma.auditLog.count({
          where: { outletId, entity: "Invoice", action: "UPDATE", createdAt: { gte: from } },
        }),
      ]);
      const varianceCount = closings.filter((c) => Math.abs(toNum(c.variance)) > 0.01).length;
      return { varianceCount, closingCount: closings.length, editCount: edits };
    })(),
    prisma.invoice.findMany({
      where: {
        outletId,
        status: { in: ["PENDING", "PARTIAL"] },
        dueDate: { lt: new Date() },
      },
      select: { id: true, invoiceNo: true, total: true, dueDate: true, customer: { select: { name: true } } },
      orderBy: { dueDate: "asc" },
      take: 10,
    }),
    outlets.length > 1
      ? (async () => {
          const recentStart = new Date();
          recentStart.setDate(recentStart.getDate() - 30);
          recentStart.setHours(0, 0, 0, 0);
          const previousEnd = new Date(recentStart);
          previousEnd.setDate(previousEnd.getDate() - 1);
          const previousStart = new Date(previousEnd);
          previousStart.setDate(previousStart.getDate() - 30);
          const trends: { name: string; changePercent: number }[] = [];
          for (const o of outlets) {
            const [recent, previous] = await Promise.all([
              prisma.invoice.aggregate({
                where: { outletId: o.id, status: { in: ["PAID", "PARTIAL"] }, createdAt: { gte: recentStart } },
                _sum: { total: true },
              }),
              prisma.invoice.aggregate({
                where: { outletId: o.id, status: { in: ["PAID", "PARTIAL"] }, createdAt: { gte: previousStart, lte: previousEnd } },
                _sum: { total: true },
              }),
            ]);
            const recentSales = toNum(recent._sum.total);
            const previousSales = toNum(previous._sum.total);
            const changePercent = previousSales > 0 ? ((recentSales - previousSales) / previousSales) * 100 : (recentSales > 0 ? 100 : 0);
            trends.push({ name: o.name, changePercent });
          }
          return trends.sort((a, b) => b.changePercent - a.changePercent);
        })()
      : Promise.resolve([]),
  ]);

  // Fast-moving (30d) and slow-moving (90d) by quantity sold
  const byProduct: Record<string, { name: string; qtySold: number }> = {};
  for (const item of movementAnalysis) {
    const pid = item.productId;
    if (!byProduct[pid]) byProduct[pid] = { name: item.product.name, qtySold: 0 };
    byProduct[pid].qtySold += item.quantity;
  }
  const sortedBySold = Object.entries(byProduct).sort(([, a], [, b]) => b.qtySold - a.qtySold);
  const fastCount = Math.max(1, Math.ceil(sortedBySold.length * 0.2));
  const fastMoving = sortedBySold.slice(0, fastCount);
  const fastIds = new Set(fastMoving.map(([pid]) => pid));

  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const slowMovingItems = await prisma.invoiceItem.findMany({
    where: {
      invoice: {
        outletId,
        status: { in: ["PAID", "PARTIAL"] },
        createdAt: { gte: ninetyDaysAgo },
      },
    },
    include: { product: { select: { id: true, name: true } } },
  });
  const byProduct90: Record<string, { name: string; qtySold: number }> = {};
  for (const item of slowMovingItems) {
    const pid = item.productId;
    if (!byProduct90[pid]) byProduct90[pid] = { name: item.product.name, qtySold: 0 };
    byProduct90[pid].qtySold += item.quantity;
  }
  const sorted90 = Object.entries(byProduct90).sort(([, a], [, b]) => a.qtySold - b.qtySold);
  // Exclude fast-moving products from slow-moving list to avoid contradictory advice
  const slowMoving = sorted90
    .filter(([pid, d]) => d.qtySold > 0 && !fastIds.has(pid))
    .slice(0, Math.max(1, Math.ceil(sorted90.length * 0.2)));

  const highDemandNeedingStock = inventoryForecastData.filter(
    (p) => p.suggestedOrder > 0 && fastMoving.some(([pid]) => pid === p.productId)
  );
  if (highDemandNeedingStock.length > 0) {
    recommends.push({
      id: "rec-increase-stock",
      title: "Increase stock for high-demand products",
      detail: `${highDemandNeedingStock.map((p) => `${p.name} (+${p.suggestedOrder} ${p.unit})`).join(", ")}. These are selling well and are low or predicted to run short.`,
      link: "/inventory",
      priority: "high",
    });
  }

  if (peakHoursData.length > 0) {
    const peakLabels = peakHoursData.map((p) => `${p.hour.toString().padStart(2, "0")}:00`).join(", ");
    recommends.push({
      id: "rec-staff-peak",
      title: "Allocate more staff during peak hours",
      detail: `Peak business hours (last ${daysBack} days): ${peakLabels}. Schedule adequate staff to avoid delays and improve service.`,
      link: "/predictions",
      priority: "medium",
    });
  }

  if (outletTrendsData.length > 0) {
    const growing = outletTrendsData.filter((t) => t.changePercent > 5);
    if (growing.length > 0) {
      recommends.push({
        id: "rec-focus-outlets",
        title: "Focus on high-performing outlets",
        detail: `Outlets with growth (last 30d vs previous 30d): ${growing.map((t) => `${t.name} (+${t.changePercent.toFixed(1)}%)`).join(", ")}. Consider scaling up inventory or promotions there.`,
        link: "/predictions",
        priority: "medium",
      });
    }
  }

  if (overdueInvoices.length > 0) {
    const list = overdueInvoices.slice(0, 5).map((inv) => `${inv.invoiceNo} (${inv.customer?.name ?? "—"})`).join(", ");
    recommends.push({
      id: "rec-follow-up-invoices",
      title: "Follow up specific unpaid invoices",
      detail: `Overdue invoices to follow up: ${list}.${overdueInvoices.length > 5 ? ` Plus ${overdueInvoices.length - 5} more.` : ""}`,
      link: "/invoices?overdue=true",
      priority: "high",
    });
  }

  // --- Warns ---
  if (slowMoving.length > 0) {
    const names = slowMoving.slice(0, 5).map(([, d]) => d.name).join(", ");
    warns.push({
      id: "warn-slow-moving",
      title: "Avoid overstocking slow-moving items",
      detail: `Slow-moving products (last 90 days): ${names}. Order only what you need to avoid tied-up capital and wastage.`,
      link: "/inventory",
      priority: "medium",
    });
  }

  if (cashRiskData.varianceCount > 0 || cashRiskData.editCount > 3) {
    warns.push({
      id: "warn-mismatches",
      title: "Do not ignore repeated mismatches",
      detail: `Cash variance on ${cashRiskData.varianceCount} day(s) and ${cashRiskData.editCount} invoice edit(s) in the last ${daysBack} days. Reconcile daily and fix root causes.`,
      link: "/faults",
      priority: cashRiskData.varianceCount > 3 ? "high" : "medium",
    });
  }

  const invoicesByDay = await prisma.invoice.findMany({
    where: {
      outletId,
      status: { in: ["PAID", "PARTIAL"] },
      createdAt: { gte: from },
    },
    select: { total: true, createdAt: true, discount: true },
  });
  const byDay: Record<string, number> = {};
  for (const inv of invoicesByDay) {
    const d = inv.createdAt.toISOString().slice(0, 10);
    byDay[d] = (byDay[d] ?? 0) + toNum(inv.total);
  }
  const dailyTotals = Object.values(byDay);
  const avgDaily = dailyTotals.length ? dailyTotals.reduce((a, b) => a + b, 0) / dailyTotals.length : 0;
  const lowRevenueDays = dailyTotals.filter((t) => t > 0 && t < avgDaily * 0.6).length;
  if (lowRevenueDays >= 3 && avgDaily > 0) {
    warns.push({
      id: "warn-discounts-low-period",
      title: "Avoid discounts during low-profit periods",
      detail: `You had ${lowRevenueDays} days with revenue well below average in the last ${daysBack} days. Offering extra discounts in such periods can hurt margins; focus on volume or cost control instead.`,
      priority: "medium",
    });
  }

  warns.push({
    id: "warn-staff-peak",
    title: "Do not assign inexperienced staff alone during peak time",
    detail: `Peak hours (${peakHoursData.length ? peakHoursData.map((p) => `${p.hour.toString().padStart(2, "0")}:00`).join(", ") : "see Predictions"}) need experienced staff to avoid errors and maintain service.`,
    link: "/predictions",
    priority: "medium",
  });

  res.json({
    recommends: recommends.slice(0, 10),
    warns: warns.slice(0, 10),
    generatedAt: new Date().toISOString(),
  });
});
