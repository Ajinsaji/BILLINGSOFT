import "dotenv/config";
import express from "express";
import cors from "cors";
import { authRouter } from "./routes/auth.js";
import { invoiceRouter } from "./routes/invoices.js";
import { customerRouter } from "./routes/customers.js";
import { productRouter } from "./routes/products.js";
import { outletRouter } from "./routes/outlets.js";
import { paymentRouter } from "./routes/payments.js";
import { dashboardRouter } from "./routes/dashboard.js";
import { dailyClosingRouter } from "./routes/dailyClosing.js";
import { reportsRouter } from "./routes/reports.js";
import { taxSlabsRouter } from "./routes/taxSlabs.js";
import { inventoryRouter } from "./routes/inventory.js";
import { usersRouter } from "./routes/users.js";
import { auditLogsRouter } from "./routes/auditLogs.js";
import { staffReportsRouter } from "./routes/staffReports.js";
import { faultsRouter } from "./routes/faults.js";
import { guardRouter } from "./routes/guard.js";
import { aiRouter } from "./routes/ai.js";
import { predictionsRouter } from "./routes/predictions.js";
import { decisionSupportRouter } from "./routes/decisionSupport.js";
import { benchmarksRouter } from "./routes/benchmarks.js";
import { notificationsRouter } from "./routes/notifications.js";
import { prisma } from "./lib/prisma.js";
import { detectFaults } from "./lib/faults.js";

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors({ origin: process.env.FRONTEND_URL || "http://localhost:5173", credentials: true }));
app.use(express.json());

// Health check
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "BetaMind API" });
});

// API routes
app.use("/api/auth", authRouter);
app.use("/api/invoices", invoiceRouter);
app.use("/api/customers", customerRouter);
app.use("/api/products", productRouter);
app.use("/api/outlets", outletRouter);
app.use("/api/payments", paymentRouter);
app.use("/api/dashboard", dashboardRouter);
app.use("/api/daily-closing", dailyClosingRouter);
app.use("/api/reports", reportsRouter);
app.use("/api/tax-slabs", taxSlabsRouter);
app.use("/api/inventory", inventoryRouter);
app.use("/api/users", usersRouter);
app.use("/api/audit-logs", auditLogsRouter);
app.use("/api/staff-reports", staffReportsRouter);
app.use("/api/faults", faultsRouter);
app.use("/api/guard", guardRouter);
app.use("/api/ai", aiRouter);
app.use("/api/predictions", predictionsRouter);
app.use("/api/decision-support", decisionSupportRouter);
app.use("/api/benchmarks", benchmarksRouter);
app.use("/api/notifications", notificationsRouter);

// Continuous background validation (every 10 minutes)
const GUARD_INTERVAL_MS = 10 * 60 * 1000;
let guardIntervalId: ReturnType<typeof setInterval> | null = null;

async function runBackgroundValidation() {
  try {
    const companies = await prisma.company.findMany({ select: { id: true } });
    for (const c of companies) {
      const faults = await detectFaults({
        companyId: c.id,
        from: new Date(Date.now() - 24 * 60 * 60 * 1000),
      });
      if (faults.length > 0) {
        console.log(`[Guard] Company ${c.id}: ${faults.length} fault(s) detected`);
      }
    }
  } catch (err) {
    console.error("[Guard] Background validation error:", err);
  }
}

app.listen(PORT, () => {
  console.log(`BetaMind API running at http://localhost:${PORT}`);
  guardIntervalId = setInterval(runBackgroundValidation, GUARD_INTERVAL_MS);
});

process.on("SIGTERM", () => {
  if (guardIntervalId) clearInterval(guardIntervalId);
});

