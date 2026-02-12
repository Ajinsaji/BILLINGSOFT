import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { body, validationResult } from "express-validator";
import { prisma } from "../lib/prisma.js";
import { authenticate, type AuthRequest } from "../middleware/auth.js";

export const authRouter = Router();
const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";

// Register (creates company + admin user + default outlet for demo)
authRouter.post(
  "/register",
  body("email").isEmail().normalizeEmail(),
  body("password").isLength({ min: 6 }),
  body("name").trim().notEmpty(),
  body("companyName").optional().trim(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }
    const { email, password, name, companyName } = req.body;
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      return res.status(400).json({ error: "Email already registered" });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const company = await prisma.company.create({
      data: { name: companyName || `${name}'s Company` },
    });
    const outlet = await prisma.outlet.create({
      data: { companyId: company.id, name: "Main Outlet" },
    });
    const user = await prisma.user.create({
      data: {
        companyId: company.id,
        outletId: outlet.id,
        email,
        passwordHash,
        name,
        role: "ADMIN",
      },
    });
    const token = jwt.sign(
      { userId: user.id, email: user.email, role: user.role },
      JWT_SECRET,
      { expiresIn: "7d" }
    );
    res.status(201).json({
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
      token,
      company: { id: company.id, name: company.name },
      outlet: { id: outlet.id, name: outlet.name },
      outlets: [{ id: outlet.id, name: outlet.name }],
    });
  }
);

// Login
authRouter.post(
  "/login",
  body("email").isEmail().normalizeEmail(),
  body("password").notEmpty(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }
    const { email, password } = req.body;
    const user = await prisma.user.findUnique({
      where: { email },
      include: { company: { include: { outlets: true } } },
    });
    if (!user || !user.isActive) {
      return res.status(401).json({ error: "Invalid credentials" });
    }
    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: "Invalid credentials" });
    }
    const token = jwt.sign(
      { userId: user.id, email: user.email, role: user.role },
      JWT_SECRET,
      { expiresIn: "7d" }
    );
    const outlet = user.outletId
      ? user.company?.outlets.find((o) => o.id === user.outletId)
      : user.company?.outlets[0];
    res.json({
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
      token,
      company: user.company ? { id: user.company.id, name: user.company.name } : null,
      outlet: outlet ? { id: outlet.id, name: outlet.name } : null,
      outlets: user.company?.outlets ?? [],
    });
  }
);

// Me
authRouter.get("/me", authenticate, async (req: AuthRequest, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        outletId: true,
        company: { select: { id: true, name: true, outlets: { select: { id: true, name: true } } } },
      },
    });
    if (!user) return res.status(404).json({ error: "User not found" });
    const outlets = user.company?.outlets ?? [];
    const outlet = user.outletId
      ? outlets.find((o) => o.id === user.outletId)
      : outlets[0];
    res.json({
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
      company: user.company ? { id: user.company.id, name: user.company.name } : null,
      outlet: outlet ? { id: outlet.id, name: outlet.name } : null,
      outlets,
    });
  } catch (err) {
    console.error("[auth/me]", err);
    res.status(500).json({ error: err instanceof Error ? err.message : "Server error" });
  }
});
