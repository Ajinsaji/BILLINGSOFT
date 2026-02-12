import { Router } from "express";
import { body, validationResult } from "express-validator";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { getOutletId } from "../lib/outlet.js";
import { authenticate, type AuthRequest } from "../middleware/auth.js";
import { logAudit } from "../lib/audit.js";

export const customerRouter = Router();

customerRouter.use(authenticate);

function toNum(v: unknown): number {
  if (typeof v === "number" && !isNaN(v)) return v;
  const n = Number(typeof v === "object" && v !== null && "toString" in v ? (v as { toString(): string }).toString() : v);
  return isNaN(n) ? 0 : n;
}

customerRouter.get("/", async (req: AuthRequest, res) => {
  const outletId = await getOutletId(req.user!.userId, req);
  if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
  const customers = await prisma.customer.findMany({
    where: { outletId },
    orderBy: { name: "asc" },
  });
  const pendingInvoices = await prisma.invoice.findMany({
    where: { outletId, customerId: { in: customers.map((c) => c.id) }, status: { in: ["PENDING", "PARTIAL"] } },
    include: { payments: { select: { amount: true } } },
  });
  const paidByInvoice: Record<string, number> = {};
  for (const inv of pendingInvoices) {
    const paid = inv.payments.reduce((s, p) => s + toNum(p.amount), 0);
    paidByInvoice[inv.id] = paid;
  }
  const outstandingByCustomer: Record<string, number> = {};
  for (const inv of pendingInvoices) {
    if (!inv.customerId) continue;
    const total = toNum(inv.total);
    const paid = paidByInvoice[inv.id] ?? 0;
    const due = total - paid;
    if (due > 0) outstandingByCustomer[inv.customerId] = (outstandingByCustomer[inv.customerId] ?? 0) + due;
  }
  const result = customers.map((c) => ({
    ...c,
    outstandingDues: outstandingByCustomer[c.id] ?? 0,
  }));
  res.json(result);
});

customerRouter.get("/:id/invoices", async (req: AuthRequest, res) => {
  const outletId = await getOutletId(req.user!.userId, req);
  if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
  const customer = await prisma.customer.findFirst({
    where: { id: req.params.id, outletId },
  });
  if (!customer) return res.status(404).json({ error: "Customer not found" });
  const invoices = await prisma.invoice.findMany({
    where: { outletId, customerId: customer.id },
    orderBy: { createdAt: "desc" },
    include: { payments: { select: { amount: true } } },
  });
  const invResult = invoices.map((inv) => {
    const total = toNum(inv.total);
    const paid = inv.payments.reduce((s, p) => s + toNum(p.amount), 0);
    const due = total - paid;
    return {
      id: inv.id,
      invoiceNo: inv.invoiceNo,
      status: inv.status,
      total,
      dueAmount: due > 0 ? due : 0,
      dueDate: inv.dueDate,
      createdAt: inv.createdAt,
    };
  });
  res.json(invResult);
});

customerRouter.get("/:id/sales", async (req: AuthRequest, res) => {
  const outletId = await getOutletId(req.user!.userId, req);
  if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
  const customer = await prisma.customer.findFirst({
    where: { id: req.params.id, outletId },
  });
  if (!customer) return res.status(404).json({ error: "Customer not found" });
  const [agg, invoices] = await Promise.all([
    prisma.invoice.aggregate({
      where: { outletId, customerId: customer.id, status: { in: ["PAID", "PARTIAL"] } },
      _sum: { total: true, taxAmount: true },
      _count: true,
    }),
    prisma.invoice.findMany({
      where: { outletId, customerId: customer.id, status: { in: ["PAID", "PARTIAL"] } },
      select: { total: true, taxAmount: true, createdAt: true },
    }),
  ]);
  const monthlyMap: Record<string, { total: number; count: number }> = {};
  for (const inv of invoices) {
    const key = new Date(inv.createdAt).toISOString().slice(0, 7);
    if (!monthlyMap[key]) monthlyMap[key] = { total: 0, count: 0 };
    monthlyMap[key].total += toNum(inv.total);
    monthlyMap[key].count += 1;
  }
  const monthly = Object.entries(monthlyMap)
    .sort(([a], [b]) => b.localeCompare(a))
    .slice(0, 12)
    .map(([month, data]) => ({ month, ...data }));
  res.json({
    totalSales: toNum(agg._sum.total),
    totalTax: toNum(agg._sum.taxAmount),
    invoiceCount: agg._count,
    monthly,
  });
});

customerRouter.get("/:id", async (req: AuthRequest, res) => {
  const outletId = await getOutletId(req.user!.userId, req);
  if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
  const customer = await prisma.customer.findFirst({
    where: { id: req.params.id, outletId },
  });
  if (!customer) return res.status(404).json({ error: "Customer not found" });
  const pendingInvoices = await prisma.invoice.findMany({
    where: { outletId, customerId: customer.id, status: { in: ["PENDING", "PARTIAL"] } },
    include: { payments: { select: { amount: true } } },
  });
  let outstandingDues = 0;
  for (const inv of pendingInvoices) {
    const total = toNum(inv.total);
    const paid = inv.payments.reduce((s, p) => s + toNum(p.amount), 0);
    outstandingDues += total - paid;
  }
  const [invoiceCount, totalSalesAgg] = await Promise.all([
    prisma.invoice.count({ where: { outletId, customerId: customer.id, status: { in: ["PAID", "PARTIAL"] } } }),
    prisma.invoice.aggregate({
      where: { outletId, customerId: customer.id, status: { in: ["PAID", "PARTIAL"] } },
      _sum: { total: true },
    }),
  ]);
  const totalSales = toNum(totalSalesAgg._sum.total);
  res.json({
    ...customer,
    outstandingDues,
    invoiceCount,
    totalSales,
  });
});

customerRouter.patch(
  "/:id",
  body("name").optional().trim().notEmpty(),
  body("phone").optional().trim(),
  body("email").optional().trim().isEmail(),
  body("gstin").optional().trim(),
  body("address").optional().trim(),
  body("stateCode").optional().trim(),
  async (req: AuthRequest, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    const outletId = await getOutletId(req.user!.userId, req);
    if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
    const existing = await prisma.customer.findFirst({
      where: { id: req.params.id, outletId },
    });
    if (!existing) return res.status(404).json({ error: "Customer not found" });
    const updates: Prisma.CustomerUpdateInput = {};
    if (req.body.name !== undefined) updates.name = req.body.name;
    if (req.body.phone !== undefined) updates.phone = req.body.phone;
    if (req.body.email !== undefined) updates.email = req.body.email;
    if (req.body.gstin !== undefined) updates.gstin = req.body.gstin;
    if (req.body.address !== undefined) updates.address = req.body.address;
    if (req.body.stateCode !== undefined) updates.stateCode = req.body.stateCode;
    const customer = await prisma.customer.update({
      where: { id: req.params.id },
      data: updates,
    });
    await logAudit({
      outletId,
      userId: req.user!.userId,
      action: "UPDATE",
      entity: "Customer",
      entityId: customer.id,
      oldData: { name: existing.name },
      newData: updates,
      ipAddress: (req as { ip?: string }).ip ?? req.socket?.remoteAddress,
    });
    res.json(customer);
  }
);

customerRouter.post(
  "/",
  body("name").trim().notEmpty(),
  body("phone").optional().trim(),
  body("email").optional().trim().isEmail(),
  body("gstin").optional().trim(),
  body("address").optional().trim(),
  body("stateCode").optional().trim(),
  async (req: AuthRequest, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    const outletId = await getOutletId(req.user!.userId, req);
    if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
    const customer = await prisma.customer.create({
      data: { outletId, ...req.body },
    });
    await logAudit({
      outletId,
      userId: req.user!.userId,
      action: "CREATE",
      entity: "Customer",
      entityId: customer.id,
      newData: { name: customer.name },
      ipAddress: (req as { ip?: string }).ip ?? req.socket?.remoteAddress,
    });
    res.status(201).json(customer);
  }
);
