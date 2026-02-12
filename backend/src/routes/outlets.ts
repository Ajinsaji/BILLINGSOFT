import { Router } from "express";
import { body, validationResult } from "express-validator";
import { prisma } from "../lib/prisma.js";
import { authenticate, requireRole, type AuthRequest } from "../middleware/auth.js";
import { logAudit } from "../lib/audit.js";

export const outletRouter = Router();

outletRouter.use(authenticate);

outletRouter.get("/", async (req: AuthRequest, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.userId },
    include: { company: { include: { outlets: true } } },
  });
  const outlets = user?.company?.outlets ?? [];
  res.json(outlets);
});

outletRouter.post(
  "/",
  requireRole("ADMIN"),
  body("name").trim().notEmpty(),
  body("address").optional().trim(),
  async (req: AuthRequest, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    const me = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: { companyId: true },
    });
    if (!me?.companyId) return res.status(400).json({ error: "No company" });
    const { name, address } = req.body;
    const outlet = await prisma.outlet.create({
      data: { companyId: me.companyId, name, address: address || null },
    });
    await logAudit({
      outletId: outlet.id,
      userId: req.user!.userId,
      action: "CREATE",
      entity: "Outlet",
      entityId: outlet.id,
      newData: { name: outlet.name },
      ipAddress: (req as { ip?: string }).ip ?? req.socket?.remoteAddress,
    });
    res.status(201).json(outlet);
  }
);

outletRouter.patch(
  "/:id",
  requireRole("ADMIN"),
  body("name").optional().trim().notEmpty(),
  body("address").optional().trim(),
  body("isActive").optional().isBoolean().toBoolean(),
  async (req: AuthRequest, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    const me = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: { companyId: true },
    });
    if (!me?.companyId) return res.status(400).json({ error: "No company" });
    const existing = await prisma.outlet.findFirst({
      where: { id: req.params.id, companyId: me.companyId },
    });
    if (!existing) return res.status(404).json({ error: "Outlet not found" });
    const updates: { name?: string; address?: string | null; isActive?: boolean } = {};
    if (req.body.name !== undefined) updates.name = req.body.name;
    if (req.body.address !== undefined) updates.address = req.body.address;
    if (req.body.isActive !== undefined) updates.isActive = req.body.isActive;
    const outlet = await prisma.outlet.update({
      where: { id: req.params.id },
      data: updates,
    });
    await logAudit({
      outletId: outlet.id,
      userId: req.user!.userId,
      action: "UPDATE",
      entity: "Outlet",
      entityId: outlet.id,
      oldData: { name: existing.name },
      newData: updates,
      ipAddress: (req as { ip?: string }).ip ?? req.socket?.remoteAddress,
    });
    res.json(outlet);
  }
);
