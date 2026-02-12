import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { getOutletId } from "../lib/outlet.js";
import { authenticate, requireRole, type AuthRequest } from "../middleware/auth.js";
import { detectFaults } from "../lib/faults.js";

export const benchmarksRouter = Router();
benchmarksRouter.use(authenticate);
benchmarksRouter.use(requireRole("ADMIN", "ACCOUNTANT"));

function toNum(v: unknown): number {
  if (typeof v === "number" && !isNaN(v)) return v;
  const n = Number(v);
  return isNaN(n) ? 0 : n;
}

/**
 * GET /api/benchmarks
 * Returns: daily business trust score, staff reliability scores, outlet performance scores,
 * best-outlet benchmark, and error frequency & resolution tracking.
 */
benchmarksRouter.get("/", async (req: AuthRequest, res) => {
  const userId = req.user!.userId;
  const outletId = await getOutletId(userId, req);
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { company: { include: { outlets: true } } },
  });
  const companyId = user?.companyId;
  const outlets = user?.company?.outlets ?? [];
  if (!companyId || outlets.length === 0) {
    return res.status(400).json({ error: "No company or outlets" });
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const outletIds = outlets.map((o) => o.id);
  const faultsNow = await detectFaults({ companyId, outletIds, from: thirtyDaysAgo });
  const faultsLast7d = faultsNow.filter((f) => new Date(f.detectedAt) >= sevenDaysAgo);

  // --- Daily business trust score (current outlet) ---
  let dailyTrustScore = 100;
  if (outletId) {
    const [todayClosing, overdueCount, faultCountCurrent] = await Promise.all([
      prisma.dailyClosing.findUnique({
        where: { outletId_date: { outletId, date: today } },
        select: { variance: true },
      }),
      prisma.invoice.count({
        where: {
          outletId,
          status: { in: ["PENDING", "PARTIAL"] },
          dueDate: { lt: today },
        },
      }),
      Promise.resolve(faultsNow.filter((f) => f.outletId === outletId).length),
    ]);
    const hasVariance = todayClosing && Math.abs(toNum(todayClosing.variance)) > 0.01;
    dailyTrustScore -= faultCountCurrent * 8;
    if (hasVariance) dailyTrustScore -= 15;
    dailyTrustScore -= Math.min(overdueCount * 2, 25);
    dailyTrustScore = Math.max(0, Math.min(100, Math.round(dailyTrustScore)));
  }

  // --- Staff reliability score (company users linked to outlets) ---
  const companyUsers = await prisma.user.findMany({
    where: { companyId, isActive: true },
    select: { id: true, name: true, email: true, outletId: true },
  });
  const staffReliability: { userId: string; name: string; email: string; score: number; invoiceCount: number; paymentCount: number; editCount: number; faultCount: number }[] = [];

  for (const u of companyUsers) {
    const [invoiceCount, paymentCount, editCount, faultCount] = await Promise.all([
      prisma.invoice.count({
        where: { createdById: u.id, createdAt: { gte: thirtyDaysAgo } },
      }),
      prisma.payment.count({
        where: { receivedById: u.id, createdAt: { gte: thirtyDaysAgo } },
      }),
      prisma.auditLog.count({
        where: { userId: u.id, action: "UPDATE", createdAt: { gte: thirtyDaysAgo } },
      }),
      Promise.resolve(faultsNow.filter((f) => f.userId === u.id).length),
    ]);
    let score = 50;
    score += Math.min(invoiceCount * 1.5, 25);
    score += Math.min(paymentCount * 1, 15);
    score -= Math.min(editCount * 2, 20);
    score -= Math.min(faultCount * 8, 30);
    score = Math.max(0, Math.min(100, Math.round(score)));
    staffReliability.push({
      userId: u.id,
      name: u.name,
      email: u.email,
      score,
      invoiceCount,
      paymentCount,
      editCount,
      faultCount,
    });
  }
  staffReliability.sort((a, b) => b.score - a.score);

  // --- Outlet performance score & best vs others ---
  const outletScores: { outletId: string; outletName: string; score: number; recentSales: number; previousSales: number; growthPercent: number; varianceDays: number; faultCount: number }[] = [];

  const recentStart = new Date();
  recentStart.setDate(recentStart.getDate() - 30);
  recentStart.setHours(0, 0, 0, 0);
  const previousEnd = new Date(recentStart);
  previousEnd.setDate(previousEnd.getDate() - 1);
  const previousStart = new Date(previousEnd);
  previousStart.setDate(previousStart.getDate() - 30);

  for (const o of outlets) {
    const [recent, previous, closings, faultCount] = await Promise.all([
      prisma.invoice.aggregate({
        where: { outletId: o.id, status: { in: ["PAID", "PARTIAL"] }, createdAt: { gte: recentStart } },
        _sum: { total: true },
      }),
      prisma.invoice.aggregate({
        where: { outletId: o.id, status: { in: ["PAID", "PARTIAL"] }, createdAt: { gte: previousStart, lte: previousEnd } },
        _sum: { total: true },
      }),
      prisma.dailyClosing.findMany({
        where: { outletId: o.id, date: { gte: thirtyDaysAgo } },
        select: { variance: true },
      }),
      Promise.resolve(faultsNow.filter((f) => f.outletId === o.id).length),
    ]);
    const recentSales = toNum(recent._sum.total);
    const previousSales = toNum(previous._sum.total);
    const growthPercent = previousSales > 0 ? ((recentSales - previousSales) / previousSales) * 100 : (recentSales > 0 ? 100 : 0);
    const varianceDays = closings.filter((c) => Math.abs(toNum(c.variance)) > 0.01).length;

    let score = 50;
    score += Math.min(growthPercent / 2, 25);
    score -= Math.min(varianceDays * 3, 25);
    score -= Math.min(faultCount * 5, 25);
    score = Math.max(0, Math.min(100, Math.round(score)));

    outletScores.push({
      outletId: o.id,
      outletName: o.name,
      score,
      recentSales,
      previousSales,
      growthPercent: Math.round(growthPercent * 10) / 10,
      varianceDays,
      faultCount,
    });
  }
  outletScores.sort((a, b) => b.score - a.score);

  const bestOutlet = outletScores[0];
  const benchmarkComparison = outletScores.map((o) => ({
    ...o,
    vsBest: bestOutlet ? (o.score / Math.max(1, bestOutlet.score)) * 100 : 100,
    isBest: o.outletId === bestOutlet?.outletId,
  }));

  // --- Error frequency & resolution tracking ---
  const byType: Record<string, number> = {};
  for (const f of faultsNow) {
    byType[f.type] = (byType[f.type] || 0) + 1;
  }
  const errorFrequency = {
    last7Days: faultsLast7d.length,
    last30Days: faultsNow.length,
    byType: Object.entries(byType).map(([type, count]) => ({ type, count })),
    currentOpen: faultsNow.length,
    resolvedNote: "Faults clear when the underlying issue is fixed (e.g. record payment, reconcile stock).",
  };

  res.json({
    dailyTrustScore: { score: dailyTrustScore, outletId, label: dailyTrustScore >= 80 ? "High" : dailyTrustScore >= 50 ? "Medium" : "Low" },
    staffReliability,
    outletScores,
    bestOutletBenchmark: { best: bestOutlet ?? null, comparison: benchmarkComparison },
    errorTracking: errorFrequency,
    generatedAt: new Date().toISOString(),
  });
});
