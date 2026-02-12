import { Router } from "express";
import { query } from "express-validator";
import { prisma } from "../lib/prisma.js";
import { getOutletId } from "../lib/outlet.js";
import { authenticate, requireRole, type AuthRequest } from "../middleware/auth.js";

export const staffReportsRouter = Router();

staffReportsRouter.use(authenticate);
staffReportsRouter.use(requireRole("ADMIN", "ACCOUNTANT"));

function toNum(v: unknown): number {
  if (typeof v === "number" && !isNaN(v)) return v;
  const n = Number(typeof v === "object" && v !== null && "toString" in v ? (v as { toString(): string }).toString() : v);
  return isNaN(n) ? 0 : n;
}

staffReportsRouter.get(
  "/invoices",
  query("from").optional().isISO8601(),
  query("to").optional().isISO8601(),
  async (req: AuthRequest, res) => {
    const outletId = await getOutletId(req.user!.userId, req);
    if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
    const from = req.query.from ? new Date(req.query.from as string) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const to = req.query.to ? new Date(req.query.to as string) : new Date();
    const invoices = await prisma.invoice.findMany({
      where: { outletId, createdAt: { gte: from, lte: to } },
      include: { createdBy: { select: { id: true, name: true, email: true } } },
    });
    const byUser: Record<string, { name: string; email: string; count: number; total: number }> = {};
    for (const inv of invoices) {
      const uid = inv.createdById ?? "unassigned";
      const name = inv.createdBy?.name ?? "—";
      const email = inv.createdBy?.email ?? "";
      if (!byUser[uid]) byUser[uid] = { name, email, count: 0, total: 0 };
      byUser[uid].count += 1;
      byUser[uid].total += toNum(inv.total);
    }
    const result = Object.entries(byUser).map(([userId, data]) => ({ userId, ...data }));
    res.json({ byStaff: result, period: { from, to } });
  }
);

staffReportsRouter.get(
  "/payments",
  query("from").optional().isISO8601(),
  query("to").optional().isISO8601(),
  async (req: AuthRequest, res) => {
    const outletId = await getOutletId(req.user!.userId, req);
    if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
    const from = req.query.from ? new Date(req.query.from as string) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const to = req.query.to ? new Date(req.query.to as string) : new Date();
    const payments = await prisma.payment.findMany({
      where: { outletId, createdAt: { gte: from, lte: to } },
      include: { receivedBy: { select: { id: true, name: true, email: true } } },
    });
    const byUser: Record<string, { name: string; email: string; count: number; total: number }> = {};
    for (const p of payments) {
      const uid = p.receivedById ?? "unassigned";
      const name = p.receivedBy?.name ?? "—";
      const email = p.receivedBy?.email ?? "";
      if (!byUser[uid]) byUser[uid] = { name, email, count: 0, total: 0 };
      byUser[uid].count += 1;
      byUser[uid].total += toNum(p.amount);
    }
    const result = Object.entries(byUser).map(([userId, data]) => ({ userId, ...data }));
    res.json({ byStaff: result, period: { from, to } });
  }
);
