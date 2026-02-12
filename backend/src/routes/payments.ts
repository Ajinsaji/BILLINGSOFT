import { Router } from "express";
import { body, validationResult } from "express-validator";
import { prisma } from "../lib/prisma.js";
import { getOutletId } from "../lib/outlet.js";
import { authenticate, type AuthRequest } from "../middleware/auth.js";
import { logAudit } from "../lib/audit.js";
import { isDayLocked } from "../lib/closedDays.js";

export const paymentRouter = Router();

paymentRouter.use(authenticate);

paymentRouter.get("/", async (req: AuthRequest, res) => {
  const outletId = await getOutletId(req.user!.userId, req);
  if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const skip = (page - 1) * limit;
  const [payments, total] = await Promise.all([
    prisma.payment.findMany({
      where: { outletId },
      include: { invoice: { select: { id: true, invoiceNo: true } }, receivedBy: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      skip,
      take: limit,
    }),
    prisma.payment.count({ where: { outletId } }),
  ]);
  res.json({ payments, total, page, limit });
});

paymentRouter.post(
  "/",
  body("invoiceId").trim().notEmpty(),
  body("amount").isFloat({ min: 0.01 }),
  body("mode").isIn(["CASH", "UPI", "CARD", "BANK", "OTHER"]),
  body("transactionId").optional().trim(),
  body("notes").optional().trim(),
  async (req: AuthRequest, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    const outletId = await getOutletId(req.user!.userId, req);
    if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
    const { invoiceId, amount, mode, transactionId, notes } = req.body;
    const today = new Date();
    if (await isDayLocked(outletId, today)) {
      return res.status(400).json({ error: "Today is locked. Cannot add payments for a closed day." });
    }
    const invoice = await prisma.invoice.findFirst({
      where: { id: invoiceId, outletId },
    });
    if (!invoice) return res.status(404).json({ error: "Invoice not found" });
    if (invoice.status === "CANCELLED")
      return res.status(400).json({ error: "Cannot pay cancelled invoice" });
    const paidAmount = await prisma.payment.aggregate({
      where: { invoiceId },
      _sum: { amount: true },
    });
    const totalPaid = Number(paidAmount._sum.amount ?? 0) + Number(amount);
    const total = Number(invoice.total);
    const newStatus = totalPaid >= total ? "PAID" : "PARTIAL";
    const [payment] = await prisma.$transaction([
      prisma.payment.create({
        data: {
          outletId,
          invoiceId,
          receivedById: req.user!.userId,
          amount,
          mode,
          transactionId: transactionId || null,
          notes: notes || null,
        },
      }),
      prisma.invoice.update({
        where: { id: invoiceId },
        data: { status: newStatus },
      }),
    ]);
    await logAudit({
      outletId,
      userId: req.user!.userId,
      action: "CREATE",
      entity: "Payment",
      entityId: payment.id,
      newData: { invoiceId, amount, mode },
      ipAddress: (req as { ip?: string }).ip ?? req.socket?.remoteAddress,
    });
    res.status(201).json(payment);
  }
);
