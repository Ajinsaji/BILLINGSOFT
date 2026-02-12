import { Router } from "express";
import { query } from "express-validator";
import { prisma } from "../lib/prisma.js";
import { authenticate, requireRole, type AuthRequest } from "../middleware/auth.js";

export const auditLogsRouter = Router();

auditLogsRouter.use(authenticate);
auditLogsRouter.use(requireRole("ADMIN", "ACCOUNTANT"));

async function getCompanyId(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { companyId: true },
  });
  return user?.companyId ?? null;
}

auditLogsRouter.get(
  "/",
  query("page").optional().isInt({ min: 1 }).toInt(),
  query("limit").optional().isInt({ min: 1, max: 100 }).toInt(),
  query("userId").optional().trim(),
  query("entity").optional().trim(),
  query("action").optional().trim(),
  async (req: AuthRequest, res) => {
    const companyId = await getCompanyId(req.user!.userId);
    if (!companyId) return res.status(400).json({ error: "No company" });
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 50;
    const skip = (page - 1) * limit;
    const where: { user?: { companyId: string; id?: string }; entity?: string; action?: string } = {
      user: { companyId },
    };
    if (req.query.userId) where.user = { companyId, id: req.query.userId as string };
    if (req.query.entity) where.entity = req.query.entity as string;
    if (req.query.action) where.action = req.query.action as string;
    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        include: { user: { select: { id: true, name: true, email: true, role: true } } },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.auditLog.count({ where }),
    ]);
    res.json({ logs, total, page, limit });
  }
);
