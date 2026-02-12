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
  res.json({ daily, grandTotal, totalTax, from: from.toISOString(), to: to.toISOString() });
});
