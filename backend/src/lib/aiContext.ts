import { prisma } from "./prisma.js";
import { getOutletId } from "./outlet.js";
import { detectFaults } from "./faults.js";
import type { Request } from "express";
import type { AIContextData } from "./aiRuleBased.js";

function toNum(v: unknown): number {
  if (typeof v === "number" && !isNaN(v)) return v;
  const n = Number(v);
  return isNaN(n) ? 0 : n;
}

export interface AIContextResult {
  text: string;
  data: AIContextData;
}

export async function buildAIContext(userId: string, req?: Request): Promise<AIContextResult> {
  const outletId = await getOutletId(userId, req);
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { company: { include: { outlets: true } } },
  });
  const companyId = user?.companyId;
  const outletIds = user?.company?.outlets?.map((o) => o.id) ?? [];
  const outlets = user?.company?.outlets ?? [];
  const data: AIContextData = {
    outletCount: outlets.length,
    outlets: outlets.map((o) => ({ name: o.name, address: o.address })),
  };
  const parts: string[] = [];

  // Dashboard summary (current outlet)
  if (outletId) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const [sales, pending, paid, overdue, products, customers, productCount, customerCount] = await Promise.all([
      prisma.invoice.aggregate({
        where: {
          outletId,
          createdAt: { gte: today },
          status: { in: ["PAID", "PARTIAL"] },
        },
        _sum: { total: true },
      }),
      prisma.invoice.count({ where: { outletId, status: "PENDING" } }),
      prisma.invoice.count({ where: { outletId, status: "PAID" } }),
      prisma.invoice.count({
        where: {
          outletId,
          status: { in: ["PENDING", "PARTIAL"] },
          dueDate: { lt: today },
        },
      }),
      prisma.product.findMany({
        where: { outletId },
        select: { id: true, name: true, price: true, stockItems: { where: { outletId }, select: { quantity: true } } },
        take: 100,
      }),
      prisma.customer.findMany({ where: { outletId }, select: { id: true, name: true }, take: 50 }),
      prisma.product.count({ where: { outletId } }),
      prisma.customer.count({ where: { outletId } }),
    ]);
    const todaySales = toNum(sales._sum.total);
    const outletName = user?.company?.outlets?.find((o) => o.id === outletId)?.name;
    data.products = products.map((p) => ({
      name: p.name,
      price: toNum(p.price),
      stock: p.stockItems[0]?.quantity ?? 0,
    }));
    Object.assign(data, {
      outletName,
      todaySales,
      pendingInvoices: pending,
      paidInvoices: paid,
      overdueInvoices: overdue,
      productCount: productCount,
      customerCount: customerCount,
    });
    parts.push(`## Current outlet (${outletName ?? "Outlet"})
- Today's sales: ₹${todaySales.toLocaleString("en-IN")}
- Pending invoices: ${pending}
- Paid invoices: ${paid}
- Overdue invoices: ${overdue}
- Products (use id for actions): ${JSON.stringify(products.slice(0, 30).map((p) => ({ id: p.id, name: p.name, price: p.price })))}
- Customers (use id for actions): ${JSON.stringify(customers.slice(0, 30).map((c) => ({ id: c.id, name: c.name })))}`);
  }

  // GST / Tax summary (last 7 days)
  if (outletId) {
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const invoices = await prisma.invoice.findMany({
      where: {
        outletId,
        status: { in: ["PAID", "PARTIAL"] },
        createdAt: { gte: weekAgo },
      },
      select: { taxAmount: true, cgstAmount: true, sgstAmount: true, igstAmount: true, total: true },
    });
    let taxTotal = 0;
    let cgst = 0;
    let sgst = 0;
    let igst = 0;
    let revenue = 0;
    for (const inv of invoices) {
      taxTotal += toNum(inv.taxAmount);
      cgst += toNum(inv.cgstAmount);
      sgst += toNum(inv.sgstAmount);
      igst += toNum(inv.igstAmount);
      revenue += toNum(inv.total);
    }
    Object.assign(data, { revenue7d: revenue, taxTotal7d: taxTotal, cgst, sgst, igst });
    parts.push(`## GST & revenue (last 7 days)
- Total revenue: ₹${revenue.toLocaleString("en-IN")}
- Total GST: ₹${taxTotal.toLocaleString("en-IN")} (CGST: ₹${cgst}, SGST: ₹${sgst}, IGST: ₹${igst})`);
  }

  // Faults
  if (companyId) {
    const faults = await detectFaults({
      companyId,
      from: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
    });
    if (faults.length > 0) {
      data.faults = faults.slice(0, 10).map((f) => ({ summary: f.summary, explanation: f.explanation }));
      parts.push(`## Detected faults (${faults.length})
${faults.slice(0, 10).map((f) => `- [${f.severity}] ${f.summary} ${f.explanation}`).join("\n")}`);
    }
  }

  // Staff performance (last 30 days)
  if (outletId && (user?.role === "ADMIN" || user?.role === "ACCOUNTANT")) {
    const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const invoices = await prisma.invoice.findMany({
      where: { outletId, createdAt: { gte: monthAgo } },
      include: { createdBy: { select: { name: true } } },
    });
    const byStaff: Record<string, { count: number; total: number }> = {};
    for (const inv of invoices) {
      const name = inv.createdBy?.name ?? "Unassigned";
      if (!byStaff[name]) byStaff[name] = { count: 0, total: 0 };
      byStaff[name].count++;
      byStaff[name].total += toNum(inv.total);
    }
    data.staff = Object.entries(byStaff).map(([name, d]) => ({ name, count: d.count, total: d.total }));
    const staffRows = data.staff.map((s) => `${s.name}: ${s.count} invoices, ₹${s.total.toLocaleString("en-IN")}`);
    parts.push(`## Staff performance (last 30 days)
${staffRows.join("\n")}`);
  }

  // Inventory low-stock (sample)
  if (outletId) {
    const products = await prisma.product.findMany({
      where: { outletId, trackStock: true },
      include: { stockItems: { where: { outletId }, select: { quantity: true } } },
      take: 50,
    });
    const lowStock = products.filter((p) => {
      const qty = p.stockItems[0]?.quantity ?? 0;
      const thresh = p.lowStockThreshold ?? 5;
      return qty < thresh;
    });
    const items = lowStock.slice(0, 10).map((p) => {
      const qty = p.stockItems[0]?.quantity ?? 0;
      const thresh = p.lowStockThreshold ?? 5;
      return `${p.name}: ${qty} (threshold ${thresh})`;
    });
    if (items.length > 0) {
      data.lowStock = lowStock.slice(0, 10).map((p) => ({
        name: p.name,
        qty: p.stockItems[0]?.quantity ?? 0,
        thresh: p.lowStockThreshold ?? 5,
      }));
      parts.push(`## Low stock alert
${items.join("\n")}`);
    }
  }

  // Outlet comparison (if multi-outlet)
  if (outletIds.length > 1 && companyId) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const outlets = user?.company?.outlets ?? [];
    const salesByOutlet: { name: string; sales: number }[] = [];
    for (const o of outlets) {
      const agg = await prisma.invoice.aggregate({
        where: {
          outletId: o.id,
          createdAt: { gte: today },
          status: { in: ["PAID", "PARTIAL"] },
        },
        _sum: { total: true },
      });
      salesByOutlet.push({ name: o.name, sales: toNum(agg._sum.total) });
    }
    data.outletComparison = salesByOutlet;
    parts.push(`## Outlet comparison (today's sales)
${salesByOutlet.map((o) => `${o.name}: ₹${o.sales.toLocaleString("en-IN")}`).join("\n")}`);
  }

  return { text: parts.join("\n\n"), data };
}

/** Build a short predictions summary for AI chat when user is on Predictions page. */
export async function getPredictionsContext(userId: string, req?: Request): Promise<string> {
  const outletId = await getOutletId(userId, req);
  if (!outletId) return "";

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { company: { include: { outlets: true } } },
  });
  const outlets = user?.company?.outlets ?? [];
  const parts: string[] = ["## Predictions & forecasts (use this to answer prediction-related questions)"];

  const daysBack = 60;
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

  const byDay: Record<string, number> = {};
  for (const inv of invoices) {
    const d = inv.createdAt.toISOString().slice(0, 10);
    byDay[d] = (byDay[d] ?? 0) + toNum(inv.total);
  }
  const sortedDays = Object.entries(byDay).sort(([a], [b]) => a.localeCompare(b));
  const values = sortedDays.map(([, v]) => v);
  const avgDaily = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  const next7Predicted = Math.round(avgDaily * 7);
  const last7Total = values.slice(-7).reduce((a, b) => a + b, 0);
  parts.push(`- Future sales: Last 7 days total ₹${last7Total.toLocaleString("en-IN")}; predicted next 7 days (avg-based): ~₹${next7Predicted.toLocaleString("en-IN")}.`);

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
  const forecastRows: string[] = [];
  for (const p of products) {
    const currentStock = stockByProduct.get(p.productId) ?? 0;
    const totalConsumed = consumed[p.productId] ?? 0;
    const avgDailyConsumption = totalConsumed / Math.max(1, daysBack);
    const needed = Math.max(0, Math.ceil(avgDailyConsumption * 14 - currentStock));
    const lowThreshold = p.lowStockThreshold ?? 5;
    const suggestedOrder = needed > 0 ? needed : (currentStock <= lowThreshold ? lowThreshold - currentStock : 0);
    if (suggestedOrder > 0) forecastRows.push(`${p.name}: +${suggestedOrder} ${p.unit}`);
  }
  if (forecastRows.length > 0) parts.push(`- Inventory suggested reorder: ${forecastRows.slice(0, 8).join("; ")}.`);

  const byHour: Record<number, number> = {};
  for (let h = 0; h < 24; h++) byHour[h] = 0;
  const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  for (const inv of invoices) {
    if (inv.createdAt >= monthAgo) byHour[inv.createdAt.getHours()] += toNum(inv.total);
  }
  const peakHours = Object.entries(byHour)
    .map(([h, sales]) => ({ hour: Number(h), sales }))
    .filter((x) => x.sales > 0)
    .sort((a, b) => b.sales - a.sales)
    .slice(0, 5)
    .map((x) => `${x.hour.toString().padStart(2, "0")}:00`);
  if (peakHours.length > 0) parts.push(`- Peak business hours (last 30 days): ${peakHours.join(", ")}.`);

  const closings = await prisma.dailyClosing.findMany({
    where: { outletId, date: { gte: monthAgo } },
    select: { variance: true },
  });
  const varianceCount = closings.filter((c) => Math.abs(toNum(c.variance)) > 0.01).length;
  const edits = await prisma.auditLog.count({
    where: { outletId, entity: "Invoice", action: "UPDATE", createdAt: { gte: monthAgo } },
  });
  let riskLevel = "LOW";
  if (varianceCount / Math.max(1, closings.length) > 0.2 || edits > 10) riskLevel = "HIGH";
  else if (varianceCount > 0 || edits > 3) riskLevel = "MEDIUM";
  parts.push(`- Cash mismatch risk: ${riskLevel}. ${varianceCount} days with variance, ${edits} invoice edits in last 30 days. Recommendation: ${riskLevel === "HIGH" ? "Reconcile daily and verify payments." : riskLevel === "MEDIUM" ? "Ensure payments recorded before closing." : "Continue recording payments promptly."}`);

  if (outlets.length > 1) {
    const recentStart = new Date();
    recentStart.setDate(recentStart.getDate() - 30);
    recentStart.setHours(0, 0, 0, 0);
    const previousEnd = new Date(recentStart);
    previousEnd.setDate(previousEnd.getDate() - 1);
    const previousStart = new Date(previousEnd);
    previousStart.setDate(previousStart.getDate() - 30);
    const trendLines: string[] = [];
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
      const trend = changePercent > 5 ? "growth" : changePercent < -5 ? "decline" : "stable";
      trendLines.push(`${o.name}: ${changePercent > 0 ? "+" : ""}${changePercent.toFixed(1)}% (${trend})`);
    }
    parts.push(`- Outlet trends (last 30d vs previous 30d): ${trendLines.join("; ")}.`);
  }

  return parts.join("\n");
}
