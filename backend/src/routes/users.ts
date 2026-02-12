import { Router } from "express";
import bcrypt from "bcryptjs";
import { body, validationResult } from "express-validator";
import { prisma } from "../lib/prisma.js";
import { authenticate, requireRole, type AuthRequest } from "../middleware/auth.js";
import { logAudit } from "../lib/audit.js";

export const usersRouter = Router();

usersRouter.use(authenticate);
usersRouter.use(requireRole("ADMIN"));

async function getOutletId(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { company: { include: { outlets: true } } },
  });
  return user?.outletId ?? user?.company?.outlets?.[0]?.id ?? null;
}

usersRouter.get("/", async (req: AuthRequest, res) => {
  const companyId = (await prisma.user.findUnique({
    where: { id: req.user!.userId },
    select: { companyId: true },
  }))?.companyId;
  if (!companyId) return res.status(400).json({ error: "No company" });
  const users = await prisma.user.findMany({
    where: { companyId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      outletId: true,
      createdAt: true,
    },
    orderBy: { name: "asc" },
  });
  const outlets = await prisma.outlet.findMany({
    where: { companyId },
    select: { id: true, name: true },
  });
  const outletMap = new Map(outlets.map((o) => [o.id, o.name]));
  const result = users.map((u) => ({
    ...u,
    outletName: u.outletId ? outletMap.get(u.outletId) ?? null : null,
  }));
  res.json(result);
});

usersRouter.post(
  "/",
  body("email").isEmail().normalizeEmail(),
  body("password").isLength({ min: 6 }),
  body("name").trim().notEmpty(),
  body("role").isIn(["ADMIN", "ACCOUNTANT", "STAFF"]),
  body("outletId").optional().trim(),
  async (req: AuthRequest, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    const { email, password, name, role, outletId } = req.body;
    const me = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: { companyId: true },
    });
    if (!me?.companyId) return res.status(400).json({ error: "No company" });
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) return res.status(400).json({ error: "Email already registered" });
    const validOutlet = outletId
      ? await prisma.outlet.findFirst({ where: { id: outletId, companyId: me.companyId } })
      : await prisma.outlet.findFirst({ where: { companyId: me.companyId } });
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: {
        companyId: me.companyId,
        outletId: validOutlet?.id ?? null,
        email,
        passwordHash,
        name,
        role,
      },
    });
    await logAudit({
      outletId: validOutlet?.id ?? null,
      userId: req.user!.userId,
      action: "CREATE",
      entity: "User",
      entityId: user.id,
      newData: { email: user.email, name: user.name, role: user.role },
      ipAddress: req.ip ?? req.socket?.remoteAddress,
    });
    res.status(201).json({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      outletId: user.outletId,
    });
  }
);

usersRouter.patch(
  "/:id",
  body("name").optional().trim().notEmpty(),
  body("role").optional().isIn(["ADMIN", "ACCOUNTANT", "STAFF"]),
  body("outletId").optional().trim(),
  body("isActive").optional().isBoolean().toBoolean(),
  async (req: AuthRequest, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    const me = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: { companyId: true },
    });
    if (!me?.companyId) return res.status(400).json({ error: "No company" });
    const existing = await prisma.user.findFirst({
      where: { id: req.params.id, companyId: me.companyId },
    });
    if (!existing) return res.status(404).json({ error: "User not found" });
    const updates: { name?: string; role?: string; outletId?: string | null; isActive?: boolean } = {};
    if (req.body.name !== undefined) updates.name = req.body.name;
    if (req.body.role !== undefined) updates.role = req.body.role;
    if (req.body.outletId !== undefined) updates.outletId = req.body.outletId || null;
    if (req.body.isActive !== undefined) updates.isActive = req.body.isActive;
    const user = await prisma.user.update({
      where: { id: req.params.id },
      data: updates,
    });
    await logAudit({
      outletId: null,
      userId: req.user!.userId,
      action: "UPDATE",
      entity: "User",
      entityId: user.id,
      oldData: { name: existing.name, role: existing.role, isActive: existing.isActive },
      newData: updates,
      ipAddress: req.ip ?? req.socket?.remoteAddress,
    });
    res.json({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      outletId: user.outletId,
      isActive: user.isActive,
    });
  }
);
