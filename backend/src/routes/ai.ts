import { Router } from "express";
import { body, validationResult } from "express-validator";
import { prisma } from "../lib/prisma.js";
import { getOutletId } from "../lib/outlet.js";
import { authenticate, type AuthRequest } from "../middleware/auth.js";
import { chat, buildAIContext } from "../lib/ai.js";
import { getPredictionsContext } from "../lib/aiContext.js";
import { ruleBasedResponse } from "../lib/aiRuleBased.js";
import { logAudit } from "../lib/audit.js";
import { checkStockForInvoice } from "../lib/guard.js";
import { isDayLocked } from "../lib/closedDays.js";

export const aiRouter = Router();

aiRouter.use(authenticate);

aiRouter.post(
  "/chat",
  body("message").trim().notEmpty().isLength({ max: 2000 }),
  body("history").optional().isArray(),
  body("history.*.role").optional().isIn(["user", "assistant"]),
  body("history.*.content").optional().isString(),
  body("contextHint").optional().isIn(["predictions"]),
  async (req: AuthRequest, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    const { message, history = [], contextHint } = req.body;
    let context = await buildAIContext(req.user!.userId, req);
    if (contextHint === "predictions") {
      const predictionsText = await getPredictionsContext(req.user!.userId, req);
      if (predictionsText) context = { ...context, text: context.text + "\n\n" + predictionsText };
    }
    try {
      let result;
      if (process.env.OPENAI_API_KEY) {
        try {
          result = await chat(message as string, context.text, history);
        } catch (llmErr) {
          result = ruleBasedResponse(message as string, context.data);
        }
      } else {
        result = ruleBasedResponse(message as string, context.data);
      }
      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "AI service error";
      res.status(502).json({ text: msg, error: msg });
    }
  }
);

aiRouter.post(
  "/execute-action",
  body("actionType").isIn(["CREATE_INVOICE", "ADD_PAYMENT", "STOCK_ADJUSTMENT"]),
  body("payload").isObject(),
  async (req: AuthRequest, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    const outletId = await getOutletId(req.user!.userId, req);
    if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
    const { actionType, payload } = req.body;

    if (actionType === "CREATE_INVOICE") {
      const today = new Date();
      if (await isDayLocked(outletId, today)) {
        return res.status(400).json({ error: "Today is locked. Cannot create invoices." });
      }
      const { customerId, customerName, items } = payload as {
        customerId?: string;
        customerName?: string;
        items: { productId?: string; productName?: string; quantity: number }[];
      };
      if (!items || !Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: "Items required" });
      }
      let resolvedCustomerId: string | null = null;
      if (customerId) {
        const c = await prisma.customer.findFirst({ where: { id: customerId, outletId } });
        if (c) resolvedCustomerId = c.id;
      } else if (customerName) {
        const c = await prisma.customer.findFirst({
          where: { outletId, name: { contains: String(customerName) } },
        });
        if (c) resolvedCustomerId = c.id;
      }
      const products = await prisma.product.findMany({ where: { outletId } });
      const productMap = new Map(products.map((p) => [p.id, p]));
      const nameMap = new Map(products.map((p) => [p.name.toLowerCase(), p]));
      const invoiceItems: { productId: string; quantity: number; unitPrice: number; taxSlab: number }[] = [];
      for (const it of items) {
        let product = it.productId ? productMap.get(it.productId) : null;
        if (!product && it.productName) {
          product = nameMap.get(String(it.productName).toLowerCase()) ?? products.find((p) => p.name.toLowerCase().includes(String(it.productName).toLowerCase())) ?? null;
        }
        if (!product) return res.status(400).json({ error: `Product not found: ${it.productName ?? it.productId}` });
        invoiceItems.push({
          productId: product.id,
          quantity: Math.max(1, Math.floor(Number(it.quantity) || 1)),
          unitPrice: Number(product.price),
          taxSlab: Number(product.taxSlab) || 0,
        });
      }
      let subtotal = 0;
      let cgstTotal = 0;
      let sgstTotal = 0;
      let igstTotal = 0;
      const createdItems: { productId: string; quantity: number; unitPrice: number; taxAmount: number; cgstAmount: number; sgstAmount: number; igstAmount: number; total: number }[] = [];
      for (const it of invoiceItems) {
        const product = products.find((p) => p.id === it.productId)!;
        const itemTotal = it.quantity * it.unitPrice;
        const itemTax = itemTotal * (it.taxSlab / 100);
        const total = itemTotal + itemTax;
        const half = itemTax / 2;
        subtotal += itemTotal;
        cgstTotal += half;
        sgstTotal += half;
        igstTotal += 0;
        createdItems.push({
          productId: it.productId,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          taxAmount: itemTax,
          cgstAmount: half,
          sgstAmount: half,
          igstAmount: 0,
          total,
        });
      }
      const taxTotal = cgstTotal + sgstTotal + igstTotal;
      const total = subtotal + taxTotal;
      const stockCheck = await checkStockForInvoice(
        outletId,
        invoiceItems.map((i) => ({ productId: i.productId, quantity: i.quantity }))
      );
      if (!stockCheck.ok) return res.status(400).json({ error: stockCheck.error });
      const lastInv = await prisma.invoice.findFirst({ where: { outletId }, orderBy: { createdAt: "desc" }, select: { invoiceNo: true } });
      const num = lastInv ? parseInt(lastInv.invoiceNo.replace(/\D/g, ""), 10) + 1 : 1;
      const invoiceNo = `INV-${String(num).padStart(4, "0")}`;
      const invoice = await prisma.invoice.create({
        data: {
          outletId,
          customerId: resolvedCustomerId,
          createdById: req.user!.userId,
          invoiceNo,
          status: "PENDING",
          subtotal,
          discount: 0,
          surcharge: 0,
          taxAmount: taxTotal,
          cgstAmount: cgstTotal,
          sgstAmount: sgstTotal,
          igstAmount: 0,
          total,
          items: { create: createdItems },
        },
        include: { customer: true, items: { include: { product: true } } },
      });
      for (const it of invoiceItems) {
        await prisma.stockItem.upsert({
          where: { outletId_productId: { outletId, productId: it.productId } },
          create: { outletId, productId: it.productId, quantity: -it.quantity },
          update: { quantity: { decrement: it.quantity } },
        });
        await prisma.stockMovement.create({
          data: { outletId, productId: it.productId, quantity: -it.quantity, type: "INVOICE", referenceId: invoice.id, userId: req.user!.userId },
        });
      }
      await logAudit({ outletId, userId: req.user!.userId, action: "CREATE", entity: "Invoice", entityId: invoice.id, newData: { invoiceNo: invoice.invoiceNo, total: invoice.total, via: "AI" }, ipAddress: (req as { ip?: string }).ip ?? req.socket?.remoteAddress });
      return res.json({ success: true, invoice: { id: invoice.id, invoiceNo: invoice.invoiceNo, total: invoice.total } });
    }

    if (actionType === "ADD_PAYMENT") {
      const { invoiceId, invoiceNo, amount, mode } = payload as { invoiceId?: string; invoiceNo?: string; amount: number; mode?: string };
      let invoice = invoiceId
        ? await prisma.invoice.findFirst({ where: { id: invoiceId, outletId } })
        : invoiceNo
        ? await prisma.invoice.findFirst({ where: { invoiceNo: invoiceNo as string, outletId } })
        : null;
      if (!invoice) return res.status(404).json({ error: "Invoice not found" });
      if (invoice.status === "CANCELLED") return res.status(400).json({ error: "Cannot pay cancelled invoice" });
      const amt = Math.max(0.01, Number(amount) || 0);
      const paid = await prisma.payment.aggregate({ where: { invoiceId: invoice.id }, _sum: { amount: true } });
      const totalPaid = Number(paid._sum.amount ?? 0) + amt;
      const newStatus = totalPaid >= Number(invoice.total) ? "PAID" : "PARTIAL";
      await prisma.payment.create({
        data: {
          outletId,
          invoiceId: invoice.id,
          receivedById: req.user!.userId,
          amount: amt,
          mode: (mode && ["CASH", "UPI", "CARD", "BANK", "OTHER"].includes(mode)) ? mode : "CASH",
        },
      });
      await prisma.invoice.update({ where: { id: invoice.id }, data: { status: newStatus } });
      await logAudit({ outletId, userId: req.user!.userId, action: "CREATE", entity: "Payment", entityId: invoice.id, newData: { invoiceId: invoice.id, amount: amt, via: "AI" }, ipAddress: (req as { ip?: string }).ip ?? req.socket?.remoteAddress });
      return res.json({ success: true, payment: { invoiceNo: invoice.invoiceNo, amount: amt } });
    }

    if (actionType === "STOCK_ADJUSTMENT") {
      const { productId, productName, quantity } = payload as { productId?: string; productName?: string; quantity: number };
      const product = productId
        ? await prisma.product.findFirst({ where: { id: productId, outletId } })
        : productName
        ? await prisma.product.findFirst({ where: { outletId, name: { contains: String(productName) } } })
        : null;
      if (!product) return res.status(404).json({ error: "Product not found" });
      const delta = Math.floor(Number(quantity) || 0);
      if (delta === 0) return res.status(400).json({ error: "Quantity cannot be zero" });
      const stock = await prisma.stockItem.upsert({
        where: { outletId_productId: { outletId, productId: product.id } },
        create: { outletId, productId: product.id, quantity: Math.max(0, delta) },
        update: { quantity: { increment: delta } },
      });
      await prisma.stockMovement.create({
        data: { outletId, productId: product.id, quantity: delta, type: "ADJUSTMENT", reason: "AI-assisted adjustment", userId: req.user!.userId },
      });
      await logAudit({ outletId, userId: req.user!.userId, action: "STOCK_ADJUST", entity: "Product", entityId: product.id, newData: { delta, newStock: stock.quantity, via: "AI" }, ipAddress: (req as { ip?: string }).ip ?? req.socket?.remoteAddress });
      return res.json({ success: true, stock: { productName: product.name, quantity: stock.quantity } });
    }

    return res.status(400).json({ error: "Unknown action type" });
  }
);
