import { Router } from "express";
import { body, query, validationResult } from "express-validator";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { getOutletId } from "../lib/outlet.js";
import { authenticate, type AuthRequest } from "../middleware/auth.js";
import { logAudit } from "../lib/audit.js";
import { isDayLocked } from "../lib/closedDays.js";
import { checkStockForInvoice } from "../lib/guard.js";

export const invoiceRouter = Router();

invoiceRouter.use(authenticate);

// List invoices
invoiceRouter.get(
  "/",
  query("outletId").optional().trim(),
  query("status").optional().isIn(["DRAFT", "PENDING", "PAID", "PARTIAL", "CANCELLED"]),
  query("page").optional().isInt({ min: 1 }).toInt(),
  query("limit").optional().isInt({ min: 1, max: 100 }).toInt(),
  async (req: AuthRequest, res) => {
    const outletId = (req.query.outletId as string) || (await getOutletId(req.user!.userId, req));
    if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
    const status = req.query.status as string | undefined;
    const overdue = req.query.overdue === "true";
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 20;
    const skip = (page - 1) * limit;
    const where: Prisma.InvoiceWhereInput = { outletId };
    if (status) where.status = status as any;
    if (overdue) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      where.dueDate = { lt: today };
      where.status = { in: ["PENDING", "PARTIAL"] };
    }
    const [invoices, total] = await Promise.all([
      prisma.invoice.findMany({
        where,
        include: {
          customer: { select: { id: true, name: true } },
          createdBy: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.invoice.count({ where }),
    ]);
    res.json({ invoices, total, page, limit });
  }
);

// Get single invoice
invoiceRouter.get("/:id", async (req: AuthRequest, res) => {
  const invoice = await prisma.invoice.findFirst({
    where: { id: req.params.id },
    include: {
      customer: true,
      createdBy: { select: { id: true, name: true, email: true } },
      items: { include: { product: true } },
      payments: true,
    },
  });
  if (!invoice) return res.status(404).json({ error: "Invoice not found" });
  res.json(invoice);
});

// Create invoice
invoiceRouter.post(
  "/",
  body("customerId").optional().trim(),
  body("items").isArray({ min: 1 }),
  body("items.*.productId").trim().notEmpty(),
  body("items.*.quantity").isInt({ min: 1 }),
  body("items.*.unitPrice").optional().isFloat({ min: 0 }),
  body("discount").optional().isFloat({ min: 0 }).toFloat(),
  body("surcharge").optional().isFloat({ min: 0 }).toFloat(),
  body("dueDate").optional().isISO8601(),
  body("isInterState").optional().isBoolean().toBoolean(),
  body("notes").optional().trim(),
  async (req: AuthRequest, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    const outletId = await getOutletId(req.user!.userId, req);
    if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
    const today = new Date();
    if (await isDayLocked(outletId, today)) {
      return res.status(400).json({ error: "Today is locked. Cannot create invoices for a closed day." });
    }
    const { customerId, items, discount = 0, surcharge = 0, dueDate, isInterState = false, notes } = req.body;
    const products = await prisma.product.findMany({
      where: { id: { in: items.map((i: any) => i.productId) }, outletId },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));
    let subtotal = 0;
    let cgstTotal = 0;
    let sgstTotal = 0;
    let igstTotal = 0;
    const invoiceItems: {
      productId: string;
      quantity: number;
      unitPrice: number;
      taxAmount: number;
      cgstAmount: number;
      sgstAmount: number;
      igstAmount: number;
      total: number;
    }[] = [];
    for (const item of items) {
      const product = productMap.get(item.productId);
      if (!product) return res.status(400).json({ error: `Product ${item.productId} not found` });
      const qty = item.quantity;
      const unitPrice = item.unitPrice ?? Number(product.price);
      const taxRate = Number(product.taxSlab) / 100;
      const itemTotal = qty * unitPrice;
      const itemTax = itemTotal * taxRate;
      const total = itemTotal + itemTax;
      subtotal += itemTotal;
      let cgst = 0;
      let sgst = 0;
      let igst = 0;
      if (isInterState) {
        igst = itemTax;
        igstTotal += igst;
      } else {
        cgst = itemTax / 2;
        sgst = itemTax / 2;
        cgstTotal += cgst;
        sgstTotal += sgst;
      }
      invoiceItems.push({
        productId: product.id,
        quantity: qty,
        unitPrice,
        taxAmount: itemTax,
        cgstAmount: cgst,
        sgstAmount: sgst,
        igstAmount: igst,
        total,
      });
    }
    const taxTotal = cgstTotal + sgstTotal + igstTotal;
    const total = subtotal + taxTotal - discount + Number(surcharge);
    const stockCheck = await checkStockForInvoice(outletId, invoiceItems.map((i) => ({ productId: i.productId, quantity: i.quantity })));
    if (!stockCheck.ok) {
      return res.status(400).json({ error: stockCheck.error, guard: true });
    }
    const lastInvoice = await prisma.invoice.findFirst({
      where: { outletId },
      orderBy: { createdAt: "desc" },
      select: { invoiceNo: true },
    });
    const num = lastInvoice
      ? parseInt(lastInvoice.invoiceNo.replace(/\D/g, ""), 10) + 1
      : 1;
    const invoiceNo = `INV-${String(num).padStart(4, "0")}`;
    const invoice = await prisma.invoice.create({
      data: {
        outletId,
        customerId: customerId || null,
        createdById: req.user!.userId,
        invoiceNo,
        status: "PENDING",
        subtotal,
        discount,
        surcharge: Number(surcharge),
        taxAmount: taxTotal,
        cgstAmount: cgstTotal,
        sgstAmount: sgstTotal,
        igstAmount: igstTotal,
        total,
        dueDate: dueDate ? new Date(dueDate) : null,
        isInterState: Boolean(isInterState),
        notes: notes || null,
        items: {
          create: invoiceItems,
        },
      },
      include: {
        customer: true,
        items: { include: { product: true } },
      },
    });
    // Deduct stock and log movements
    for (const item of invoiceItems) {
      await prisma.stockItem.upsert({
        where: {
          outletId_productId: { outletId, productId: item.productId },
        },
        create: { outletId, productId: item.productId, quantity: -item.quantity },
        update: { quantity: { decrement: item.quantity } },
      });
      await prisma.stockMovement.create({
        data: {
          outletId,
          productId: item.productId,
          quantity: -item.quantity,
          type: "INVOICE",
          referenceId: invoice.id,
          userId: req.user!.userId,
        },
      });
    }
    await logAudit({
      outletId,
      userId: req.user!.userId,
      action: "CREATE",
      entity: "Invoice",
      entityId: invoice.id,
      newData: { invoiceNo: invoice.invoiceNo, total: invoice.total, customerId: invoice.customerId },
      ipAddress: (req as { ip?: string }).ip ?? req.socket?.remoteAddress,
    });
    res.status(201).json(invoice);
  }
);
