import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { getOutletId } from "../lib/outlet.js";
import { authenticate, type AuthRequest } from "../middleware/auth.js";

export const reportsRouter = Router();

reportsRouter.use(authenticate);

reportsRouter.get("/sales", async (req: AuthRequest, res) => {
  const outletId = await getOutletId(req.user!.userId, req);
  if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
  const from = req.query.from ? new Date(req.query.from as string) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const to = req.query.to ? new Date(req.query.to as string) : new Date();
  from.setHours(0, 0, 0, 0);
  to.setHours(23, 59, 59, 999);
  const invoices = await prisma.invoice.findMany({
    where: {
      outletId,
      createdAt: { gte: from, lte: to },
      status: { in: ["PAID", "PARTIAL"] },
    },
    select: {
      total: true,
      createdAt: true,
      taxAmount: true,
      discount: true,
    },
  });
  const byDay: Record<string, { total: number; count: number; tax: number }> = {};
  let grandTotal = 0;
  let totalTax = 0;
  for (const inv of invoices) {
    const d = inv.createdAt.toISOString().slice(0, 10);
    if (!byDay[d]) byDay[d] = { total: 0, count: 0, tax: 0 };
    const t = Number(inv.total);
    byDay[d].total += t;
    byDay[d].count += 1;
    byDay[d].tax += Number(inv.taxAmount ?? 0);
    grandTotal += t;
    totalTax += Number(inv.taxAmount ?? 0);
  }
  const daily = Object.entries(byDay)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, data]) => ({ date, ...data }));

  // Monthly aggregation for comparison
  const byMonth: Record<string, { total: number; count: number; tax: number }> = {};
  for (const [date, data] of Object.entries(byDay)) {
    const monthKey = date.slice(0, 7);
    if (!byMonth[monthKey]) byMonth[monthKey] = { total: 0, count: 0, tax: 0 };
    byMonth[monthKey].total += data.total;
    byMonth[monthKey].count += data.count;
    byMonth[monthKey].tax += data.tax;
  }
  const monthly = Object.entries(byMonth)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, data]) => ({ month, ...data }));

  res.json({ daily, monthly, grandTotal, totalTax, from: from.toISOString(), to: to.toISOString() });
});

// Payment mode breakdown (for pie chart)
reportsRouter.get("/payment-modes", async (req: AuthRequest, res) => {
  const outletId = await getOutletId(req.user!.userId, req);
  if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
  const from = req.query.from ? new Date(req.query.from as string) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const to = req.query.to ? new Date(req.query.to as string) : new Date();
  from.setHours(0, 0, 0, 0);
  to.setHours(23, 59, 59, 999);
  const payments = await prisma.payment.findMany({
    where: { outletId, createdAt: { gte: from, lte: to } },
    select: { mode: true, amount: true },
  });
  const byMode: Record<string, number> = {};
  let total = 0;
  for (const p of payments) {
    const mode = p.mode || "OTHER";
    byMode[mode] = (byMode[mode] ?? 0) + Number(p.amount);
    total += Number(p.amount);
  }
  const breakdown = Object.entries(byMode).map(([mode, amount]) => ({ mode, amount, share: total ? (amount / total) * 100 : 0 }));
  res.json({ breakdown, total, from: from.toISOString(), to: to.toISOString() });
});

// Outlet-wise comparison (company-wide; only when user has multiple outlets)
reportsRouter.get("/outlet-comparison", async (req: AuthRequest, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.userId },
    include: { company: { include: { outlets: true } } },
  });
  const outlets = user?.company?.outlets ?? [];
  if (outlets.length === 0) return res.status(400).json({ error: "No outlets" });
  const from = req.query.from ? new Date(req.query.from as string) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const to = req.query.to ? new Date(req.query.to as string) : new Date();
  from.setHours(0, 0, 0, 0);
  to.setHours(23, 59, 59, 999);
  const outletIds = outlets.map((o) => o.id);
  const invoices = await prisma.invoice.findMany({
    where: {
      outletId: { in: outletIds },
      createdAt: { gte: from, lte: to },
      status: { in: ["PAID", "PARTIAL"] },
    },
    select: { outletId: true, total: true },
  });
  const byOutlet: Record<string, number> = {};
  for (const inv of invoices) {
    byOutlet[inv.outletId] = (byOutlet[inv.outletId] ?? 0) + Number(inv.total);
  }
  const outletMap = new Map(outlets.map((o) => [o.id, o]));
  const comparison = outletIds.map((id) => ({
    outletId: id,
    outletName: outletMap.get(id)?.name ?? "",
    total: byOutlet[id] ?? 0,
  }));
  res.json({ comparison, from: from.toISOString(), to: to.toISOString() });
});

function toNum(v: unknown): number {
  if (typeof v === "number" && !isNaN(v)) return v;
  const n = Number(v);
  return isNaN(n) ? 0 : n;
}

// GST & tax report (CGST, SGST, IGST by day and month)
reportsRouter.get("/gst", async (req: AuthRequest, res) => {
  const outletId = await getOutletId(req.user!.userId, req);
  if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
  const from = req.query.from ? new Date(req.query.from as string) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const to = req.query.to ? new Date(req.query.to as string) : new Date();
  from.setHours(0, 0, 0, 0);
  to.setHours(23, 59, 59, 999);
  const invoices = await prisma.invoice.findMany({
    where: {
      outletId,
      createdAt: { gte: from, lte: to },
      status: { in: ["PAID", "PARTIAL"] },
    },
    select: { total: true, taxAmount: true, cgstAmount: true, sgstAmount: true, igstAmount: true, createdAt: true },
  });
  const byDay: Record<string, { revenue: number; tax: number; cgst: number; sgst: number; igst: number }> = {};
  let totalRevenue = 0, totalTax = 0, totalCgst = 0, totalSgst = 0, totalIgst = 0;
  for (const inv of invoices) {
    const d = inv.createdAt.toISOString().slice(0, 10);
    if (!byDay[d]) byDay[d] = { revenue: 0, tax: 0, cgst: 0, sgst: 0, igst: 0 };
    const rev = toNum(inv.total);
    const tax = toNum(inv.taxAmount);
    const cgst = toNum(inv.cgstAmount);
    const sgst = toNum(inv.sgstAmount);
    const igst = toNum(inv.igstAmount);
    byDay[d].revenue += rev;
    byDay[d].tax += tax;
    byDay[d].cgst += cgst;
    byDay[d].sgst += sgst;
    byDay[d].igst += igst;
    totalRevenue += rev;
    totalTax += tax;
    totalCgst += cgst;
    totalSgst += sgst;
    totalIgst += igst;
  }
  const daily = Object.entries(byDay)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, data]) => ({ date, ...data }));
  const byMonth: Record<string, { revenue: number; tax: number; cgst: number; sgst: number; igst: number }> = {};
  for (const [date, data] of Object.entries(byDay)) {
    const monthKey = date.slice(0, 7);
    if (!byMonth[monthKey]) byMonth[monthKey] = { revenue: 0, tax: 0, cgst: 0, sgst: 0, igst: 0 };
    byMonth[monthKey].revenue += data.revenue;
    byMonth[monthKey].tax += data.tax;
    byMonth[monthKey].cgst += data.cgst;
    byMonth[monthKey].sgst += data.sgst;
    byMonth[monthKey].igst += data.igst;
  }
  const monthly = Object.entries(byMonth)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, data]) => ({ month, ...data }));
  res.json({
    daily,
    monthly,
    summary: { totalRevenue, totalTax, totalCgst, totalSgst, totalIgst },
    from: from.toISOString(),
    to: to.toISOString(),
  });
});

// Revenue report with yearly aggregation
reportsRouter.get("/revenue", async (req: AuthRequest, res) => {
  const outletId = await getOutletId(req.user!.userId, req);
  if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
  const from = req.query.from ? new Date(req.query.from as string) : new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
  const to = req.query.to ? new Date(req.query.to as string) : new Date();
  from.setHours(0, 0, 0, 0);
  to.setHours(23, 59, 59, 999);
  const invoices = await prisma.invoice.findMany({
    where: {
      outletId,
      createdAt: { gte: from, lte: to },
      status: { in: ["PAID", "PARTIAL"] },
    },
    select: { total: true, createdAt: true },
  });
  const byDay: Record<string, number> = {};
  const byMonth: Record<string, number> = {};
  const byYear: Record<string, number> = {};
  for (const inv of invoices) {
    const d = inv.createdAt.toISOString().slice(0, 10);
    const m = d.slice(0, 7);
    const y = d.slice(0, 4);
    const t = toNum(inv.total);
    byDay[d] = (byDay[d] ?? 0) + t;
    byMonth[m] = (byMonth[m] ?? 0) + t;
    byYear[y] = (byYear[y] ?? 0) + t;
  }
  const daily = Object.entries(byDay).sort(([a], [b]) => a.localeCompare(b)).map(([date, total]) => ({ date, total }));
  const monthly = Object.entries(byMonth).sort(([a], [b]) => a.localeCompare(b)).map(([month, total]) => ({ month, total }));
  const yearly = Object.entries(byYear).sort(([a], [b]) => a.localeCompare(b)).map(([year, total]) => ({ year, total }));
  res.json({ daily, monthly, yearly, from: from.toISOString(), to: to.toISOString() });
});
