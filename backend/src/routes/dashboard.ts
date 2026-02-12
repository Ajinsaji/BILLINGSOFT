import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { getOutletId } from "../lib/outlet.js";
import { authenticate, type AuthRequest } from "../middleware/auth.js";

export const dashboardRouter = Router();

dashboardRouter.use(authenticate);

dashboardRouter.get("/summary", async (req: AuthRequest, res) => {
  const outletId = await getOutletId(req.user!.userId, req);
  if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [todaySales, pendingCount, paidCount, productCount, customerCount, overdueCount] =
    await Promise.all([
      prisma.invoice.aggregate({
        where: {
          outletId,
          createdAt: { gte: today },
          status: { in: ["PAID", "PARTIAL"] },
        },
        _sum: { total: true },
      }),
      prisma.invoice.count({
        where: { outletId, status: "PENDING" },
      }),
      prisma.invoice.count({
        where: { outletId, status: "PAID" },
      }),
      prisma.product.count({ where: { outletId } }),
      prisma.customer.count({ where: { outletId } }),
      prisma.invoice.count({
        where: {
          outletId,
          status: { in: ["PENDING", "PARTIAL"] },
          dueDate: { lt: today },
        },
      }),
    ]);
  const totalVal = todaySales._sum.total;
  const todaySalesNum = typeof totalVal === "number" ? totalVal : Number(totalVal?.toString() ?? 0) || 0;
  res.json({
    todaySales: todaySalesNum,
    pendingInvoices: pendingCount,
    paidInvoices: paidCount,
    productCount,
    customerCount,
    overdueInvoices: overdueCount,
  });
});

dashboardRouter.get("/company-summary", async (req: AuthRequest, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.userId },
    include: { company: { include: { outlets: true } } },
  });
  const companyId = user?.companyId;
  if (!companyId || !user?.company) return res.status(400).json({ error: "No company" });
  const outlets = user.company.outlets;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const outletIds = outlets.map((o) => o.id);
  const [salesByOutlet, todaySalesTotal, pendingTotal, paidTotal, overdueTotal, productTotal, customerTotal] =
    await Promise.all([
      Promise.all(
        outletIds.map(async (outletId) => {
          const [sales, pending, paid] = await Promise.all([
            prisma.invoice.aggregate({
              where: {
                outletId,
                createdAt: { gte: today },
                status: { in: ["PAID", "PARTIAL"] },
              },
              _sum: { total: true },
            }),
            prisma.invoice.count({ where: { outletId, status: "PENDING" } }),
            prisma.invoice.count({ where: { outletId, status: "PAID" } }),
          ]);
          const totalVal = sales._sum.total;
          const todaySales = typeof totalVal === "number" ? totalVal : Number(totalVal?.toString() ?? 0) || 0;
          return { outletId, todaySales, pending, paid };
        })
      ),
      prisma.invoice.aggregate({
        where: {
          outletId: { in: outletIds },
          createdAt: { gte: today },
          status: { in: ["PAID", "PARTIAL"] },
        },
        _sum: { total: true },
      }),
      prisma.invoice.count({
        where: { outletId: { in: outletIds }, status: "PENDING" },
      }),
      prisma.invoice.count({
        where: { outletId: { in: outletIds }, status: "PAID" },
      }),
      prisma.invoice.count({
        where: {
          outletId: { in: outletIds },
          status: { in: ["PENDING", "PARTIAL"] },
          dueDate: { lt: today },
        },
      }),
      prisma.product.count({ where: { outletId: { in: outletIds } } }),
      prisma.customer.count({ where: { outletId: { in: outletIds } } }),
    ]);
  const totalVal = todaySalesTotal._sum.total;
  const todaySalesNum = typeof totalVal === "number" ? totalVal : Number(totalVal?.toString() ?? 0) || 0;
  const outletMap = new Map(outlets.map((o) => [o.id, o]));
  const byOutlet = salesByOutlet.map((s) => ({
    outletId: s.outletId,
    outletName: outletMap.get(s.outletId)?.name ?? "",
    todaySales: s.todaySales,
    pendingInvoices: s.pending,
    paidInvoices: s.paid,
  }));
  res.json({
    companyName: user.company.name,
    todaySales: todaySalesNum,
    pendingInvoices: pendingTotal,
    paidInvoices: paidTotal,
    overdueInvoices: overdueTotal,
    productCount: productTotal,
    customerCount: customerTotal,
    outlets: byOutlet,
  });
});
