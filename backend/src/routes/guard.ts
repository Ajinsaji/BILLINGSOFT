import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { authenticate, requireRole, type AuthRequest } from "../middleware/auth.js";
import { detectFaults } from "../lib/faults.js";

export const guardRouter = Router();

guardRouter.use(authenticate);
guardRouter.use(requireRole("ADMIN", "ACCOUNTANT"));

async function getCompanyId(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { companyId: true },
  });
  return user?.companyId ?? null;
}

/**
 * GET /api/guard/status - Live guard status (fault count, recent faults)
 * Used for real-time monitoring and continuous background validation.
 */
guardRouter.get("/status", async (req: AuthRequest, res) => {
  const companyId = await getCompanyId(req.user!.userId);
  if (!companyId) return res.status(400).json({ error: "No company" });
  const faults = await detectFaults({
    companyId,
    from: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000),
  });
  const highSeverity = faults.filter((f) => f.severity === "HIGH").length;
  res.json({
    faultCount: faults.length,
    highSeverityCount: highSeverity,
    recentFaults: faults.slice(0, 5),
    lastCheck: new Date().toISOString(),
  });
});
