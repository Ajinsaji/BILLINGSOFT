import { Router } from "express";
import { query, validationResult } from "express-validator";
import { prisma } from "../lib/prisma.js";
import { authenticate, requireRole, type AuthRequest } from "../middleware/auth.js";
import { detectFaults, type FaultType } from "../lib/faults.js";

export const faultsRouter = Router();

faultsRouter.use(authenticate);
faultsRouter.use(requireRole("ADMIN", "ACCOUNTANT"));

async function getCompanyId(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { companyId: true },
  });
  return user?.companyId ?? null;
}

faultsRouter.get(
  "/",
  query("outletId").optional().trim(),
  query("from").optional().isISO8601(),
  query("to").optional().isISO8601(),
  query("userId").optional().trim(),
  query("type").optional().isIn([
    "MISSING_PAYMENT",
    "PAID_WITHOUT_RECORD",
    "EDITED_INVOICE",
    "INVENTORY_MISMATCH",
    "DAILY_CLOSING_SHORTAGE",
    "DAILY_CLOSING_EXCESS",
  ]),
  query("limit").optional().isInt({ min: 1, max: 200 }).toInt(),
  async (req: AuthRequest, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    const companyId = await getCompanyId(req.user!.userId);
    if (!companyId) return res.status(400).json({ error: "No company" });
    const outletId = req.query.outletId as string | undefined;
    const from = req.query.from ? new Date(req.query.from as string) : undefined;
    const to = req.query.to ? new Date(req.query.to as string) : undefined;
    const userId = req.query.userId as string | undefined;
    const type = req.query.type as FaultType | undefined;
    const limit = Number(req.query.limit) || 100;
    const outletIds = outletId ? [outletId] : undefined;
    const faults = await detectFaults({
      companyId,
      outletIds,
      from,
      to,
      userId,
      type,
    });
    res.json({ faults: faults.slice(0, limit) });
  }
);
