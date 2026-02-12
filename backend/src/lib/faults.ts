import { prisma } from "./prisma.js";

export type FaultType =
  | "MISSING_PAYMENT"
  | "PAID_WITHOUT_RECORD"
  | "EDITED_INVOICE"
  | "INVENTORY_MISMATCH"
  | "DAILY_CLOSING_SHORTAGE"
  | "DAILY_CLOSING_EXCESS";

export type FaultSeverity = "HIGH" | "MEDIUM" | "LOW";

export interface Fault {
  id: string;
  type: FaultType;
  severity: FaultSeverity;
  outletId: string;
  outletName: string;
  entityType: string;
  entityId: string | null;
  summary: string;
  explanation: string;
  userId: string | null;
  userName: string | null;
  detectedAt: string;
  metadata: Record<string, unknown>;
}

function formatCurrency(n: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);
}

function formatTime(d: Date) {
  return d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });
}

function formatDate(d: Date) {
  return d.toLocaleDateString("en-IN");
}

interface FaultFilters {
  companyId: string;
  outletIds?: string[];
  from?: Date;
  to?: Date;
  userId?: string;
  type?: FaultType;
}

export async function detectFaults(filters: FaultFilters): Promise<Fault[]> {
  const faults: Fault[] = [];
  const { companyId, outletIds, from, to, userId, type } = filters;

  const outlets = await prisma.outlet.findMany({
    where: { companyId, ...(outletIds?.length ? { id: { in: outletIds } } : {}) },
    select: { id: true, name: true },
  });

  const dateFilter =
    from || to
      ? {
          ...(from ? { gte: from } : {}),
          ...(to ? { lte: to } : {}),
        }
      : undefined;

  for (const outlet of outlets) {
    const outletId = outlet.id;
    const outletName = outlet.name;

    // 1. Missing payments: Invoice PAID/PARTIAL but sum(payments) < total
    if (!type || type === "MISSING_PAYMENT" || type === "PAID_WITHOUT_RECORD") {
      const invoices = await prisma.invoice.findMany({
        where: {
          outletId,
          status: { in: ["PAID", "PARTIAL"] },
          ...(dateFilter ? { createdAt: dateFilter } : {}),
        },
        include: {
          payments: true,
          createdBy: { select: { id: true, name: true } },
        },
      });
      for (const inv of invoices) {
        const total = Number(inv.total);
        const paid = inv.payments.reduce((s, p) => s + Number(p.amount), 0);
        const shortage = total - paid;
        if (shortage > 0.01) {
          const isNoPayment = paid === 0;
          const faultType = isNoPayment ? "PAID_WITHOUT_RECORD" : "MISSING_PAYMENT";
          if (type && type !== faultType) continue;
          if (userId && inv.createdById !== userId) continue;
          const time = formatTime(inv.updatedAt);
          const explanation = isNoPayment
            ? `Invoice ${inv.invoiceNo} marked ${inv.status} without any payment recorded at ${time}.`
            : `Invoice ${inv.invoiceNo} marked ${inv.status} with only ${formatCurrency(paid)} recorded; ${formatCurrency(shortage)} missing.`;
          faults.push({
            id: `fault-${outletId}-inv-${inv.id}`,
            type: faultType,
            severity: isNoPayment ? "HIGH" : "MEDIUM",
            outletId,
            outletName,
            entityType: "Invoice",
            entityId: inv.id,
            summary: `${formatCurrency(shortage)} ${isNoPayment ? "unrecorded" : "shortage"} in ${outletName}.`,
            explanation: `Likely cause: ${explanation}`,
            userId: inv.createdById,
            userName: inv.createdBy?.name ?? null,
            detectedAt: inv.updatedAt.toISOString(),
            metadata: { invoiceNo: inv.invoiceNo, total, paid, shortage },
          });
        }
      }
    }

    // 2. Edited invoices from audit log
    if (!type || type === "EDITED_INVOICE") {
      const logs = await prisma.auditLog.findMany({
        where: {
          outletId,
          entity: "Invoice",
          action: "UPDATE",
          ...(dateFilter ? { createdAt: dateFilter } : {}),
          ...(userId ? { userId } : {}),
          oldData: { not: null },
          newData: { not: null },
        },
        include: { user: { select: { id: true, name: true } } },
        orderBy: { createdAt: "desc" },
      });
      for (const log of logs) {
        try {
          if (!log.oldData || !log.newData) continue;
          const entityId = log.entityId;
          let invoiceNo = "?";
          if (entityId) {
            const inv = await prisma.invoice.findUnique({
              where: { id: entityId },
              select: { invoiceNo: true },
            });
            if (inv) invoiceNo = inv.invoiceNo;
          }
          let oldD: Record<string, unknown> = {};
          try {
            oldD = log.oldData ? JSON.parse(log.oldData) : {};
          } catch {
            // ignore
          }
          const time = formatTime(log.createdAt);
          faults.push({
            id: `fault-${outletId}-audit-${log.id}`,
            type: "EDITED_INVOICE",
            severity: "MEDIUM",
            outletId,
            outletName,
            entityType: "Invoice",
            entityId: log.entityId,
            summary: `Invoice ${invoiceNo} was edited in ${outletName}.`,
            explanation: `Likely cause: Changes were made at ${time}. Staff: ${log.user?.name ?? "—"}.`,
            userId: log.userId,
            userName: log.user?.name ?? null,
            detectedAt: log.createdAt.toISOString(),
            metadata: { invoiceNo, auditLogId: log.id, oldData: oldD },
          });
        } catch {
          // skip malformed log
        }
      }
    }

    // 3. Inventory vs billing mismatch
    if (!type || type === "INVENTORY_MISMATCH") {
      const products = await prisma.product.findMany({
        where: { outletId },
        select: { id: true, name: true },
      });
      for (const prod of products) {
        const [billed, moved] = await Promise.all([
          prisma.invoiceItem.aggregate({
            where: {
              productId: prod.id,
              invoice: {
                outletId,
                status: { not: "CANCELLED" },
                ...(dateFilter ? { createdAt: dateFilter } : {}),
              },
            },
            _sum: { quantity: true },
          }),
          prisma.stockMovement.aggregate({
            where: {
              outletId,
              productId: prod.id,
              type: "INVOICE",
              ...(dateFilter ? { createdAt: dateFilter } : {}),
            },
            _sum: { quantity: true },
          }),
        ]);
        const billedQty = billed._sum.quantity ?? 0;
        const movedQty = Math.abs(moved._sum.quantity ?? 0);
        const diff = billedQty - movedQty;
        if (Math.abs(diff) > 0) {
          faults.push({
            id: `fault-${outletId}-prod-${prod.id}`,
            type: "INVENTORY_MISMATCH",
            severity: diff > 0 ? "HIGH" : "MEDIUM",
            outletId,
            outletName,
            entityType: "Product",
            entityId: prod.id,
            summary: `Inventory mismatch for "${prod.name}" in ${outletName}: ${billedQty} billed vs ${movedQty} in stock movements.`,
            explanation: `Likely cause: ${diff > 0 ? "Billing exceeds stock deduction" : "Stock deduction exceeds billing"}. Difference: ${diff} units.`,
            userId: null,
            userName: null,
            detectedAt: new Date().toISOString(),
            metadata: { productName: prod.name, billedQty, movedQty, diff },
          });
        }
      }
    }

    // 4. Daily closing shortage / excess
    if (!type || type === "DAILY_CLOSING_SHORTAGE" || type === "DAILY_CLOSING_EXCESS") {
      const closings = await prisma.dailyClosing.findMany({
        where: {
          outletId,
          ...(dateFilter ? { date: dateFilter } : {}),
        },
      });
      for (const c of closings) {
        const v = Number(c.variance);
        if (Math.abs(v) < 0.01) continue;
        const faultType = v < 0 ? "DAILY_CLOSING_SHORTAGE" : "DAILY_CLOSING_EXCESS";
        if (type && type !== faultType) continue;
        const closedBy = c.closedById
          ? await prisma.user.findUnique({
              where: { id: c.closedById },
              select: { name: true },
            })
          : null;
        const dateStr = formatDate(c.date);
        const summary =
          v < 0
            ? `${formatCurrency(Math.abs(v))} shortage detected in ${outletName} on ${dateStr}.`
            : `${formatCurrency(v)} excess detected in ${outletName} on ${dateStr}.`;
        const explanation =
          v < 0
            ? `Likely cause: Actual cash (${formatCurrency(c.actualCash)}) is less than expected (${formatCurrency(c.expectedCash)}).`
            : `Likely cause: Actual cash (${formatCurrency(c.actualCash)}) exceeds expected (${formatCurrency(c.expectedCash)}).`;
        faults.push({
          id: `fault-${outletId}-closing-${c.id}`,
          type: faultType,
          severity: v < 0 ? "HIGH" : "MEDIUM",
          outletId,
          outletName,
          entityType: "DailyClosing",
          entityId: c.id,
          summary,
          explanation,
          userId: c.closedById,
          userName: closedBy?.name ?? null,
          detectedAt: (c.closedAt ?? c.createdAt).toISOString(),
          metadata: {
            date: c.date.toISOString().slice(0, 10),
            expectedCash: Number(c.expectedCash),
            actualCash: Number(c.actualCash),
            variance: v,
          },
        });
      }
    }
  }

  // Sort by detectedAt desc
  faults.sort((a, b) => new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime());
  return faults;
}
