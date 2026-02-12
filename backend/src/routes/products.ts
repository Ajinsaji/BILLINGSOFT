import { Router } from "express";
import { body, validationResult } from "express-validator";
import { prisma } from "../lib/prisma.js";
import { getOutletId } from "../lib/outlet.js";
import { authenticate, type AuthRequest } from "../middleware/auth.js";
import { logAudit } from "../lib/audit.js";
import { checkStockAdjustment, isAbnormalAdjustment, logGuardAlert } from "../lib/guard.js";

export const productRouter = Router();

productRouter.use(authenticate);

productRouter.get("/", async (req: AuthRequest, res) => {
  try {
    const outletId = await getOutletId(req.user!.userId, req);
    if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
    const products = await prisma.product.findMany({
      where: { outletId },
      include: {
        stockItems: { where: { outletId }, select: { quantity: true } },
      },
      orderBy: { name: "asc" },
    });
    const withStock = products.map((p) => ({
      ...p,
      stock: p.stockItems[0]?.quantity ?? 0,
    }));
    res.json(withStock);
  } catch (err) {
    console.error("[products]", err);
    res.status(500).json({ error: err instanceof Error ? err.message : "Server error" });
  }
});

productRouter.post(
  "/",
  body("name").trim().notEmpty(),
  body("price").isFloat({ min: 0 }),
  body("sku").optional().trim(),
  body("barcode").optional().trim(),
  body("unit").optional().trim(),
  body("taxSlab").optional().isFloat({ min: 0 }).toFloat(),
  body("trackStock").optional().isBoolean().toBoolean(),
  body("initialStock").optional().isInt({ min: 0 }).toInt(),
  body("lowStockThreshold").optional().isInt({ min: 0 }).toInt(),
  async (req: AuthRequest, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    const outletId = await getOutletId(req.user!.userId, req);
    if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
    const { initialStock = 0, ...data } = req.body;
    let barcode = (data.barcode as string)?.trim() || null;
    if (!barcode) {
      const count = await prisma.product.count({ where: { outletId } });
      barcode = `BC${String(count + 1).padStart(8, "0")}`;
    }
    const product = await prisma.product.create({
      data: {
        outletId,
        name: data.name,
        price: data.price,
        sku: data.sku,
        barcode,
        unit: data.unit || "pcs",
        taxSlab: data.taxSlab ?? 0,
        trackStock: data.trackStock ?? true,
        lowStockThreshold: data.lowStockThreshold ?? 5,
      },
    });
    if (data.trackStock !== false && initialStock > 0) {
      await prisma.stockItem.upsert({
        where: { outletId_productId: { outletId, productId: product.id } },
        create: { outletId, productId: product.id, quantity: initialStock },
        update: { quantity: { increment: initialStock } },
      });
      await prisma.stockMovement.create({
        data: {
          outletId,
          productId: product.id,
          quantity: initialStock,
          type: "ADJUSTMENT",
          reason: "Initial stock",
          userId: req.user!.userId,
        },
      });
    }
    const stock = await prisma.stockItem.findUnique({
      where: { outletId_productId: { outletId, productId: product.id } },
    });
    await logAudit({
      outletId,
      userId: req.user!.userId,
      action: "CREATE",
      entity: "Product",
      entityId: product.id,
      newData: { name: product.name, price: product.price },
      ipAddress: (req as { ip?: string }).ip ?? req.socket?.remoteAddress,
    });
    res.status(201).json({ ...product, stock: stock?.quantity ?? 0 });
  }
);

productRouter.patch(
  "/:id/stock",
  body("quantity").isInt().toInt(),
  body("reason").optional().trim(),
  async (req: AuthRequest, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    const outletId = await getOutletId(req.user!.userId, req);
    if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
    const product = await prisma.product.findFirst({ where: { id: req.params.id, outletId } });
    if (!product) return res.status(404).json({ error: "Product not found" });
    const delta = Number(req.body.quantity);
    const reason = (req.body.reason as string)?.trim() || null;
    const existingStock = await prisma.stockItem.findUnique({
      where: { outletId_productId: { outletId, productId: product.id } },
      select: { quantity: true },
    });
    const currentStock = existingStock?.quantity ?? 0;
    const stockCheck = await checkStockAdjustment(outletId, product.id, delta);
    if (!stockCheck.ok) {
      await logGuardAlert({
        outletId,
        userId: req.user!.userId,
        action: "BLOCKED",
        entity: "GuardAlert",
        entityId: product.id,
        message: stockCheck.error!,
        metadata: { productName: product.name, delta, currentStock },
        ipAddress: (req as { ip?: string }).ip ?? req.socket?.remoteAddress,
      });
      return res.status(400).json({ error: stockCheck.error, guard: true });
    }
    if (isAbnormalAdjustment(currentStock, delta)) {
      await logGuardAlert({
        outletId,
        userId: req.user!.userId,
        action: "ALERT",
        entity: "GuardAlert",
        entityId: product.id,
        message: `Abnormal inventory adjustment for "${product.name}": ${delta > 0 ? "+" : ""}${delta} units (current: ${currentStock})`,
        metadata: { productName: product.name, delta, currentStock, reason },
        ipAddress: (req as { ip?: string }).ip ?? req.socket?.remoteAddress,
      });
    }
    const stock = await prisma.stockItem.upsert({
      where: { outletId_productId: { outletId, productId: product.id } },
      create: { outletId, productId: product.id, quantity: Math.max(0, delta) },
      update: { quantity: { increment: delta } },
    });
    await prisma.stockMovement.create({
      data: {
        outletId,
        productId: product.id,
        quantity: delta,
        type: "ADJUSTMENT",
        reason,
        userId: req.user!.userId,
      },
    });
    await logAudit({
      outletId,
      userId: req.user!.userId,
      action: "STOCK_ADJUST",
      entity: "Product",
      entityId: product.id,
      newData: { delta, reason, newStock: stock.quantity },
      ipAddress: (req as { ip?: string }).ip ?? req.socket?.remoteAddress,
    });
    res.json({ productId: product.id, stock: stock.quantity });
  }
);

productRouter.get("/by-barcode/:barcode", async (req: AuthRequest, res) => {
  const outletId = await getOutletId(req.user!.userId, req);
  if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
  const product = await prisma.product.findFirst({
    where: { outletId, barcode: req.params.barcode },
    include: {
      stockItems: { where: { outletId }, select: { quantity: true } },
    },
  });
  if (!product) return res.status(404).json({ error: "Product not found" });
  res.json({
    ...product,
    stock: product.stockItems[0]?.quantity ?? 0,
  });
});
