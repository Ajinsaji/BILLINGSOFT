import { Router } from "express";
import { query } from "express-validator";
import { prisma } from "../lib/prisma.js";
import { getOutletId } from "../lib/outlet.js";
import { authenticate, type AuthRequest } from "../middleware/auth.js";

export const predictionsRouter = Router();
predictionsRouter.use(authenticate);

function toNum(v: unknown): number {
  if (typeof v === "number" && !isNaN(v)) return v;
  const n = Number(v);
  return isNaN(n) ? 0 : n;
}

/** Simple linear trend: returns predicted value for step n (0 = next period). */
function linearForecast(values: number[], nextSteps: number): number[] {
  if (values.length < 2) {
    const avg = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
    return Array.from({ length: nextSteps }, () => avg);
  }
  const n = values.length;
  let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
  for (let i = 0; i < n; i++) {
    sumX += i;
    sumY += values[i];
    sumXY += i * values[i];
    sumX2 += i * i;
  }
  const slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX) || 0;
  const intercept = (sumY - slope * sumX) / n;
  return Array.from({ length: nextSteps }, (_, i) => Math.max(0, intercept + slope * (n + i)));
}

/** Future sales prediction: daily or monthly, with horizon (days or months). */
predictionsRouter.get(
  "/sales",
  query("period").optional().isIn(["daily", "monthly"]),
  query("horizon").optional().isInt({ min: 1, max: 90 }).toInt(),
  async (req: AuthRequest, res) => {
    const outletId = await getOutletId(req.user!.userId, req);
    if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
    const period = (req.query.period as string) || "daily";
    const horizon = Number(req.query.horizon) || (period === "daily" ? 7 : 3);

    const daysBack = period === "daily" ? Math.max(60, horizon * 4) : 365;
    const from = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000);
    from.setHours(0, 0, 0, 0);

    const invoices = await prisma.invoice.findMany({
      where: {
        outletId,
        status: { in: ["PAID", "PARTIAL"] },
        createdAt: { gte: from },
      },
      select: { total: true, createdAt: true },
    });

    if (period === "daily") {
      const byDay: Record<string, number> = {};
      for (const inv of invoices) {
        const d = inv.createdAt.toISOString().slice(0, 10);
        byDay[d] = (byDay[d] ?? 0) + toNum(inv.total);
      }
      const sorted = Object.entries(byDay).sort(([a], [b]) => a.localeCompare(b));
      const values = sorted.map(([, v]) => v);
      const labels = sorted.map(([d]) => d);
      const forecast = linearForecast(values, horizon);
      const nextDates: string[] = [];
      for (let i = 1; i <= horizon; i++) {
        const d = new Date();
        d.setDate(d.getDate() + i);
        nextDates.push(d.toISOString().slice(0, 10));
      }
      return res.json({
        period: "daily",
        historical: labels.map((date, i) => ({ date, sales: values[i] })),
        forecast: nextDates.map((date, i) => ({ date, predictedSales: Math.round(forecast[i]) })),
        horizon,
      });
    }

    const byMonth: Record<string, number> = {};
    for (const inv of invoices) {
      const m = inv.createdAt.toISOString().slice(0, 7);
      byMonth[m] = (byMonth[m] ?? 0) + toNum(inv.total);
    }
    const sorted = Object.entries(byMonth).sort(([a], [b]) => a.localeCompare(b));
    const values = sorted.map(([, v]) => v);
    const forecast = linearForecast(values, horizon);
    const nextMonths: string[] = [];
    for (let i = 1; i <= horizon; i++) {
      const d = new Date();
      d.setMonth(d.getMonth() + i);
      nextMonths.push(d.toISOString().slice(0, 7));
    }
    res.json({
      period: "monthly",
      historical: sorted.map(([month, sales]) => ({ month, sales })),
      forecast: nextMonths.map((month, i) => ({ month, predictedSales: Math.round(forecast[i]) })),
      horizon,
    });
  }
);

/** Inventory requirement forecasting: consumption rate + suggested order. */
predictionsRouter.get("/inventory", async (req: AuthRequest, res) => {
  const outletId = await getOutletId(req.user!.userId, req);
  if (!outletId) return res.status(400).json({ error: "No outlet assigned" });

  const daysBack = 60;
  const from = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000);
  const items = await prisma.invoiceItem.findMany({
    where: {
      invoice: {
        outletId,
        status: { in: ["PAID", "PARTIAL"] },
        createdAt: { gte: from },
      },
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
  for (const item of items) {
    consumed[item.productId] = (consumed[item.productId] ?? 0) + item.quantity;
  }
  const forecast: { productId: string; name: string; unit: string; currentStock: number; avgDailyConsumption: number; daysCover: number; suggestedOrder: number; lowThreshold: number | null }[] = [];
  const avgDays = Math.max(1, daysBack);
  for (const p of products) {
    const currentStock = stockByProduct.get(p.productId) ?? 0;
    const totalConsumed = consumed[p.productId] ?? 0;
    const avgDailyConsumption = totalConsumed / avgDays;
    const daysCover = avgDailyConsumption > 0 ? currentStock / avgDailyConsumption : 999;
    const daysToForecast = 14;
    const needed = Math.max(0, Math.ceil(avgDailyConsumption * daysToForecast - currentStock));
    const lowThreshold = p.lowStockThreshold ?? 5;
    const suggestedOrder = needed > 0 ? needed : (currentStock <= lowThreshold ? lowThreshold - currentStock : 0);
    forecast.push({
      productId: p.id,
      name: p.name,
      unit: p.unit,
      currentStock,
      avgDailyConsumption: Math.round(avgDailyConsumption * 100) / 100,
      daysCover: Math.round(daysCover * 1) / 1,
      suggestedOrder,
      lowThreshold,
    });
  }
  forecast.sort((a, b) => b.suggestedOrder - a.suggestedOrder || b.avgDailyConsumption - a.avgDailyConsumption);
  res.json({ forecast, periodDays: daysBack });
});

/** Peak business hours: sales and count by hour (0-23). */
predictionsRouter.get("/peak-hours", async (req: AuthRequest, res) => {
  const outletId = await getOutletId(req.user!.userId, req);
  if (!outletId) return res.status(400).json({ error: "No outlet assigned" });

  const daysBack = 30;
  const from = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000);
  const invoices = await prisma.invoice.findMany({
    where: {
      outletId,
      status: { in: ["PAID", "PARTIAL"] },
      createdAt: { gte: from },
    },
    select: { total: true, createdAt: true },
  });

  const byHour: Record<number, { sales: number; count: number }> = {};
  for (let h = 0; h < 24; h++) byHour[h] = { sales: 0, count: 0 };
  for (const inv of invoices) {
    const h = inv.createdAt.getHours();
    byHour[h].sales += toNum(inv.total);
    byHour[h].count += 1;
  }
  const hourly = Array.from({ length: 24 }, (_, h) => ({
    hour: h,
    label: `${h.toString().padStart(2, "0")}:00`,
    sales: byHour[h].sales,
    count: byHour[h].count,
  }));
  const maxSales = Math.max(...hourly.map((x) => x.sales), 1);
  const peakHours = hourly
    .filter((x) => x.sales > 0)
    .sort((a, b) => b.sales - a.sales)
    .slice(0, 5)
    .map((x) => ({ hour: x.hour, label: x.label, sales: x.sales, share: Math.round((x.sales / maxSales) * 100) }));
  res.json({ hourly, peakHours, periodDays: daysBack });
});

/** Risk prediction for cash mismatch: historical variances + faults. */
predictionsRouter.get("/cash-risk", async (req: AuthRequest, res) => {
  const outletId = await getOutletId(req.user!.userId, req);
  if (!outletId) return res.status(400).json({ error: "No outlet assigned" });

  const daysBack = 30;
  const from = new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000);
  const [closings, faults] = await Promise.all([
    prisma.dailyClosing.findMany({
      where: { outletId, date: { gte: from } },
      select: { date: true, variance: true, expectedCash: true, actualCash: true },
    }),
    prisma.auditLog.findMany({
      where: {
        outletId,
        entity: "Invoice",
        action: "UPDATE",
        createdAt: { gte: from },
      },
      select: { id: true },
    }),
  ]);

  const varianceCount = closings.filter((c) => Math.abs(toNum(c.variance)) > 0.01).length;
  const totalVariance = closings.reduce((s, c) => s + Math.abs(toNum(c.variance)), 0);
  const editCount = faults.length;
  const closingCount = closings.length;

  let score = 0;
  if (closingCount > 0 && varianceCount / closingCount > 0.2) score += 40;
  else if (varianceCount > 0) score += 20;
  if (totalVariance > 5000) score += 30;
  else if (totalVariance > 500) score += 15;
  if (editCount > 10) score += 20;
  else if (editCount > 3) score += 10;
  const riskLevel = score >= 50 ? "HIGH" : score >= 25 ? "MEDIUM" : "LOW";

  const messages: string[] = [];
  if (riskLevel === "HIGH") {
    messages.push("Frequent cash variances or invoice edits detected. Reconcile daily closings and verify payment recording.");
  } else if (riskLevel === "MEDIUM") {
    messages.push("Some cash mismatches in the last 30 days. Ensure all payments are recorded before closing.");
  } else {
    messages.push("Cash reconciliation looks stable. Continue recording payments promptly and closing daily.");
  }
  if (varianceCount > 0) {
    messages.push(`${varianceCount} day(s) had cash variance in the last ${daysBack} days.`);
  }
  if (editCount > 0) {
    messages.push(`${editCount} invoice edit(s) in the period—review for consistency.`);
  }

  res.json({
    riskLevel,
    score: Math.min(100, score),
    varianceDays: varianceCount,
    totalVarianceAmount: Math.round(totalVariance * 100) / 100,
    invoiceEdits: editCount,
    message: messages.join(" "),
    periodDays: daysBack,
  });
});

/** Outlet-wise growth or decline prediction (company-wide). */
predictionsRouter.get("/outlet-trends", async (req: AuthRequest, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.userId },
    include: { company: { include: { outlets: true } } },
  });
  const outlets = user?.company?.outlets ?? [];
  if (outlets.length === 0) return res.status(400).json({ error: "No outlets" });

  const outletIds = outlets.map((o) => o.id);
  const now = new Date();
  const recentEnd = new Date(now);
  recentEnd.setHours(0, 0, 0, 0);
  const recentStart = new Date(recentEnd);
  recentStart.setDate(recentStart.getDate() - 30);
  const previousEnd = new Date(recentStart);
  previousEnd.setDate(previousEnd.getDate() - 1);
  const previousStart = new Date(previousEnd);
  previousStart.setDate(previousStart.getDate() - 30);

  const trends: { outletId: string; outletName: string; recentSales: number; previousSales: number; changePercent: number; trend: "growth" | "decline" | "stable" }[] = [];

  for (const outlet of outlets) {
    const [recent, previous] = await Promise.all([
      prisma.invoice.aggregate({
        where: {
          outletId: outlet.id,
          status: { in: ["PAID", "PARTIAL"] },
          createdAt: { gte: recentStart, lte: recentEnd },
        },
        _sum: { total: true },
      }),
      prisma.invoice.aggregate({
        where: {
          outletId: outlet.id,
          status: { in: ["PAID", "PARTIAL"] },
          createdAt: { gte: previousStart, lte: previousEnd },
        },
        _sum: { total: true },
      }),
    ]);
    const recentSales = toNum(recent._sum.total);
    const previousSales = toNum(previous._sum.total);
    const changePercent = previousSales > 0 ? ((recentSales - previousSales) / previousSales) * 100 : (recentSales > 0 ? 100 : 0);
    const trend: "growth" | "decline" | "stable" = changePercent > 5 ? "growth" : changePercent < -5 ? "decline" : "stable";
    trends.push({
      outletId: outlet.id,
      outletName: outlet.name,
      recentSales,
      previousSales,
      changePercent: Math.round(changePercent * 10) / 10,
      trend,
    });
  }
  trends.sort((a, b) => b.changePercent - a.changePercent);
  res.json({ trends, recentPeriod: "last 30 days", previousPeriod: "previous 30 days" });
});
