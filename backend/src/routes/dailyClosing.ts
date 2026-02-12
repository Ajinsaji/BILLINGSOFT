import { Router } from "express";
import { body, query, validationResult } from "express-validator";
import { prisma } from "../lib/prisma.js";
import { getOutletId } from "../lib/outlet.js";
import { authenticate, requireRole, type AuthRequest } from "../middleware/auth.js";
import { logAudit } from "../lib/audit.js";
import { isDayLocked } from "../lib/closedDays.js";
import { sendDailyClosingNotification } from "../lib/notifications.js";

export const dailyClosingRouter = Router();

dailyClosingRouter.use(authenticate);

const MODES = ["CASH", "UPI", "CARD", "BANK", "OTHER"] as const;

async function getExpectedByMode(outletId: string, date: Date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const next = new Date(d);
  next.setDate(next.getDate() + 1);
  const groups = await prisma.payment.groupBy({
    by: ["mode"],
    where: {
      outletId,
      createdAt: { gte: d, lt: next },
    },
    _sum: { amount: true },
  });
  const map: Record<string, number> = { CASH: 0, UPI: 0, CARD: 0, BANK: 0, OTHER: 0 };
  for (const g of groups) {
    const mode = (g.mode && MODES.includes(g.mode as any)) ? g.mode : "OTHER";
    map[mode] = Number(g._sum.amount ?? 0);
  }
  return map;
}

// GET /tally?date=YYYY-MM-DD - expected breakdown by mode from payments
dailyClosingRouter.get("/tally", query("date").isISO8601(), async (req: AuthRequest, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
  const outletId = await getOutletId(req.user!.userId, req);
  if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
  const d = new Date(req.query.date as string);
  d.setHours(0, 0, 0, 0);
  const expected = await getExpectedByMode(outletId, d);
  const total = Object.values(expected).reduce((a, b) => a + b, 0);
  res.json({ date: d.toISOString().slice(0, 10), expected, total });
});

// GET / - list closings
dailyClosingRouter.get("/", async (req: AuthRequest, res) => {
  const outletId = await getOutletId(req.user!.userId, req);
  if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
  const limit = Math.min(90, Math.max(1, Number(req.query.limit) || 30));
  const closings = await prisma.dailyClosing.findMany({
    where: { outletId },
    orderBy: { date: "desc" },
    take: limit,
  });
  res.json(closings);
});

// POST / - create or update closing (auto-calc expected from payments; accept actuals)
dailyClosingRouter.post(
  "/",
  body("date").isISO8601(),
  body("expectedCash").optional().isFloat({ min: 0 }),
  body("actualCash").optional().isFloat(), // if omitted, uses existing or 0
  body("actualUpi").optional().isFloat({ min: 0 }),
  body("actualCard").optional().isFloat({ min: 0 }),
  body("actualBank").optional().isFloat({ min: 0 }),
  body("notes").optional().trim(),
  async (req: AuthRequest, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    const outletId = await getOutletId(req.user!.userId, req);
    if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
    const { date, expectedCash, actualCash, actualUpi, actualCard, actualBank, notes } = req.body;
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    const existing = await prisma.dailyClosing.findUnique({
      where: { outletId_date: { outletId, date: d } },
    });
    if (existing?.isLocked) return res.status(400).json({ error: "Day is locked" });

    const expected = await getExpectedByMode(outletId, d);
    const expCash = expectedCash !== undefined ? Number(expectedCash) : expected.CASH;
    const expUpi = expected.UPI;
    const expCard = expected.CARD;
    const expBank = expected.BANK;
    const actCash = actualCash !== undefined ? Number(actualCash) : Number(existing?.actualCash ?? expCash);
    const actUpi = actualUpi !== undefined ? Number(actualUpi) : Number(existing?.actualUpi ?? expUpi);
    const actCard = actualCard !== undefined ? Number(actualCard) : Number(existing?.actualCard ?? expCard);
    const actBank = actualBank !== undefined ? Number(actualBank) : Number(existing?.actualBank ?? expBank);

    const variance = actCash - expCash;
    const varianceUpi = actUpi - expUpi;
    const varianceCard = actCard - expCard;
    const varianceBank = actBank - expBank;

    const closing = await prisma.dailyClosing.upsert({
      where: { outletId_date: { outletId, date: d } },
      create: {
        outletId,
        date: d,
        expectedCash: expCash,
        actualCash: actCash,
        variance,
        expectedUpi: expUpi,
        expectedCard: expCard,
        expectedBank: expBank,
        actualUpi: actUpi,
        actualCard: actCard,
        actualBank: actBank,
        varianceUpi,
        varianceCard,
        varianceBank,
        isLocked: false,
        closedAt: new Date(),
        closedById: req.user!.userId,
        notes: notes || null,
      },
      update: {
        expectedCash: expCash,
        actualCash: actCash,
        variance,
        expectedUpi: expUpi,
        expectedCard: expCard,
        expectedBank: expBank,
        actualUpi: actUpi,
        actualCard: actCard,
        actualBank: actBank,
        varianceUpi,
        varianceCard,
        varianceBank,
        closedAt: new Date(),
        closedById: req.user!.userId,
        notes: notes || null,
      },
    });
    await logAudit({
      outletId,
      userId: req.user!.userId,
      action: existing ? "UPDATE" : "CREATE",
      entity: "DailyClosing",
      entityId: closing.id,
      newData: { date: closing.date, expectedCash: closing.expectedCash, actualCash: closing.actualCash },
      ipAddress: (req as { ip?: string }).ip ?? req.socket?.remoteAddress,
    });
    // Optional: send daily closing notification when NOTIFICATION_EMAIL is set
    prisma.dailyClosing
      .findUnique({
        where: { id: closing.id },
        include: { outlet: { select: { name: true } } },
      })
      .then((withOutlet) => {
        if (withOutlet) sendDailyClosingNotification(withOutlet).catch((e) => console.error("[DailyClosing] notification error:", e));
      });
    res.json(closing);
  }
);

// PATCH /:id/lock - lock a closed day (ADMIN only)
dailyClosingRouter.patch(
  "/:id/lock",
  requireRole("ADMIN"),
  async (req: AuthRequest, res) => {
    const outletId = await getOutletId(req.user!.userId, req);
    if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
    const closing = await prisma.dailyClosing.findFirst({
      where: { id: req.params.id, outletId },
    });
    if (!closing) return res.status(404).json({ error: "Closing not found" });
    const updated = await prisma.dailyClosing.update({
      where: { id: req.params.id },
      data: { isLocked: true },
    });
    await logAudit({
      outletId,
      userId: req.user!.userId,
      action: "UPDATE",
      entity: "DailyClosing",
      entityId: closing.id,
      newData: { isLocked: true },
      ipAddress: (req as { ip?: string }).ip ?? req.socket?.remoteAddress,
    });
    res.json(updated);
  }
);

// GET /company?date=YYYY-MM-DD - outlet-wise tally comparison
dailyClosingRouter.get("/company", query("date").isISO8601(), async (req: AuthRequest, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
  const user = await prisma.user.findUnique({
    where: { id: req.user!.userId },
    include: { company: { include: { outlets: true } } },
  });
  const outlets = user?.company?.outlets ?? [];
  if (outlets.length === 0) return res.json({ outlets: [], companyTotal: null });
  const d = new Date(req.query.date as string);
  d.setHours(0, 0, 0, 0);
  const results = await Promise.all(
    outlets.map(async (o) => {
      const [expected, closing] = await Promise.all([
        getExpectedByMode(o.id, d),
        prisma.dailyClosing.findUnique({
          where: { outletId_date: { outletId: o.id, date: d } },
        }),
      ]);
      const total = Object.values(expected).reduce((a, b) => a + b, 0);
      return {
        outletId: o.id,
        outletName: o.name,
        expected,
        totalExpected: total,
        closing: closing
          ? {
              actualCash: Number(closing.actualCash),
              actualUpi: Number(closing.actualUpi),
              actualCard: Number(closing.actualCard),
              actualBank: Number(closing.actualBank),
              variance: Number(closing.variance),
              isLocked: closing.isLocked,
            }
          : null,
      };
    })
  );
  const companyTotal = results.reduce(
    (acc, r) => {
      const expected: Record<string, number> = {};
      for (const m of MODES) {
        expected[m] = (acc.expected[m] ?? 0) + (r.expected[m] ?? 0);
      }
      return { expected, totalExpected: acc.totalExpected + r.totalExpected };
    },
    { expected: {} as Record<string, number>, totalExpected: 0 }
  );
  res.json({ outlets: results, companyTotal });
});
