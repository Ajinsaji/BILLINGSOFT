import { prisma } from "./prisma.js";
import { logAudit } from "./audit.js";

/** Threshold: adjustment > this many units is considered abnormal */
const ABNORMAL_ADJUSTMENT_UNITS = 50;

/** Threshold: adjustment > this % of current stock is considered abnormal */
const ABNORMAL_ADJUSTMENT_PERCENT = 0.5;

export interface GuardResult {
  ok: boolean;
  error?: string;
  alert?: string;
}

/**
 * Check if invoice creation would result in negative stock for any product.
 */
export async function checkStockForInvoice(
  outletId: string,
  items: { productId: string; quantity: number }[]
): Promise<GuardResult> {
  for (const item of items) {
    const stock = await prisma.stockItem.findUnique({
      where: { outletId_productId: { outletId, productId: item.productId } },
      select: { quantity: true },
    });
    const current = stock?.quantity ?? 0;
    const after = current - item.quantity;
    if (after < 0) {
      const product = await prisma.product.findUnique({
        where: { id: item.productId },
        select: { name: true },
      });
      return {
        ok: false,
        error: `Insufficient stock for "${product?.name ?? "product"}": have ${current}, need ${item.quantity}.`,
      };
    }
  }
  return { ok: true };
}

/**
 * Check if stock adjustment would result in negative stock.
 */
export async function checkStockAdjustment(
  outletId: string,
  productId: string,
  delta: number
): Promise<GuardResult> {
  if (delta >= 0) return { ok: true };
  const stock = await prisma.stockItem.findUnique({
    where: { outletId_productId: { outletId, productId } },
    select: { quantity: true },
  });
  const current = stock?.quantity ?? 0;
  const after = current + delta;
  if (after < 0) {
    const product = await prisma.product.findUnique({
      where: { id: productId },
      select: { name: true },
    });
    return {
      ok: false,
      error: `Insufficient stock for "${product?.name ?? "product"}": current ${current}, cannot reduce by ${Math.abs(delta)}.`,
    };
  }
  return { ok: true };
}

/**
 * Check if adjustment is abnormal (large absolute change).
 */
export function isAbnormalAdjustment(currentStock: number, delta: number): boolean {
  const absDelta = Math.abs(delta);
  if (absDelta >= ABNORMAL_ADJUSTMENT_UNITS) return true;
  if (currentStock > 0 && absDelta / currentStock >= ABNORMAL_ADJUSTMENT_PERCENT) return true;
  return false;
}

/**
 * Log an abnormal inventory alert to audit.
 */
export async function logGuardAlert(params: {
  outletId: string;
  userId: string;
  action: "BLOCKED" | "ALERT";
  entity: string;
  entityId?: string;
  message: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}): Promise<void> {
  try {
    await logAudit({
      outletId: params.outletId,
      userId: params.userId,
      action: params.action,
      entity: params.entity,
      entityId: params.entityId ?? undefined,
      newData: { message: params.message, ...params.metadata },
      ipAddress: params.ipAddress,
    });
  } catch (err) {
    console.error("Guard alert log failed:", err);
  }
}
