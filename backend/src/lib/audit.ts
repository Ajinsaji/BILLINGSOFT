import { prisma } from "./prisma.js";

export async function logAudit(params: {
  outletId: string | null;
  userId: string;
  action: string;
  entity: string;
  entityId?: string | null;
  oldData?: unknown;
  newData?: unknown;
  ipAddress?: string | null;
}) {
  try {
    await prisma.auditLog.create({
      data: {
        outletId: params.outletId,
        userId: params.userId,
        action: params.action,
        entity: params.entity,
        entityId: params.entityId ?? null,
        oldData: params.oldData != null ? JSON.stringify(params.oldData) : null,
        newData: params.newData != null ? JSON.stringify(params.newData) : null,
        ipAddress: params.ipAddress ?? null,
      },
    });
  } catch (err) {
    console.error("Audit log failed:", err);
  }
}
