import { Router } from "express";
import { query } from "express-validator";
import { prisma } from "../lib/prisma.js";
import { getOutletId } from "../lib/outlet.js";
import { authenticate, type AuthRequest } from "../middleware/auth.js";

export const inventoryRouter = Router();

inventoryRouter.use(authenticate);

// Fast/slow moving product analysis
inventoryRouter.get(
  "/movement-analysis",
  query("from").optional().isISO8601(),
  query("to").optional().isISO8601(),
  async (req: AuthRequest, res) => {
    const outletId = await getOutletId(req.user!.userId, req);
    if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
    const from = req.query.from ? new Date(req.query.from as string) : new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const to = req.query.to ? new Date(req.query.to as string) : new Date();
    const items = await prisma.invoiceItem.findMany({
      where: {
        invoice: {
          outletId,
          status: { in: ["PAID", "PARTIAL"] },
          createdAt: { gte: from, lte: to },
        },
      },
      include: { product: { select: { id: true, name: true } } },
    });
    const byProduct: Record<string, { productId: string; name: string; qtySold: number }> = {};
    for (const item of items) {
      const pid = item.productId;
      if (!byProduct[pid]) byProduct[pid] = { productId: pid, name: item.product.name, qtySold: 0 };
      byProduct[pid].qtySold += item.quantity;
    }
    const sorted = Object.values(byProduct).sort((a, b) => b.qtySold - a.qtySold);
    const total = sorted.length;
    const fastCount = Math.max(1, Math.ceil(total * 0.2));
    const slowCount = Math.max(1, Math.ceil(total * 0.2));
    const fastMoving = sorted.slice(0, fastCount);
    const slowMoving = sorted.slice(-slowCount).reverse();
    res.json({ fastMoving, slowMoving, period: { from, to } });
  }
);

// Stock sold without invoice (manual reductions not tied to invoices)
inventoryRouter.get(
  "/stock-without-invoice",
  query("from").optional().isISO8601(),
  query("to").optional().isISO8601(),
  async (req: AuthRequest, res) => {
    const outletId = await getOutletId(req.user!.userId, req);
    if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
    const from = req.query.from ? new Date(req.query.from as string) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const to = req.query.to ? new Date(req.query.to as string) : new Date();
    const adjustments = await prisma.stockMovement.findMany({
      where: {
        outletId,
        type: "ADJUSTMENT",
        quantity: { lt: 0 },
        createdAt: { gte: from, lte: to },
      },
      include: { product: { select: { id: true, name: true } } },
      orderBy: { createdAt: "desc" },
    });
    const byProduct: Record<string, { productId: string; name: string; qtyReduced: number; items: { reason: string | null; qty: number; date: string }[] }> = {};
    for (const m of adjustments) {
      const pid = m.productId;
      if (!byProduct[pid]) {
        byProduct[pid] = { productId: pid, name: m.product.name, qtyReduced: 0, items: [] };
      }
      byProduct[pid].qtyReduced += Math.abs(m.quantity);
      byProduct[pid].items.push({
        reason: m.reason,
        qty: m.quantity,
        date: m.createdAt.toISOString(),
      });
    }
    const result = Object.values(byProduct);
    res.json({ items: result, period: { from, to } });
  }
);

// Daily consumption (quantity sold per day) for graphs
inventoryRouter.get(
  "/consumption",
  query("from").optional().isISO8601(),
  query("to").optional().isISO8601(),
  async (req: AuthRequest, res) => {
    const outletId = await getOutletId(req.user!.userId, req);
    if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
    const from = req.query.from ? new Date(req.query.from as string) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const to = req.query.to ? new Date(req.query.to as string) : new Date();
    const items = await prisma.invoiceItem.findMany({
      where: {
        invoice: {
          outletId,
          status: { in: ["PAID", "PARTIAL"] },
          createdAt: { gte: from, lte: to },
        },
      },
      select: { quantity: true, productId: true, invoice: { select: { createdAt: true } } },
    });
    const byDay: Record<string, number> = {};
    const byDayProduct: Record<string, Record<string, number>> = {};
    for (const item of items) {
      const d = item.invoice.createdAt.toISOString().slice(0, 10);
      byDay[d] = (byDay[d] ?? 0) + item.quantity;
      if (!byDayProduct[d]) byDayProduct[d] = {};
      byDayProduct[d][item.productId] = (byDayProduct[d][item.productId] ?? 0) + item.quantity;
    }
    const daily = Object.entries(byDay)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, quantity]) => ({ date, quantity }));
    res.json({ daily, from: from.toISOString(), to: to.toISOString() });
  }
);
