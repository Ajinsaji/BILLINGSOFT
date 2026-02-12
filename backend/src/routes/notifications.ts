import { Router } from "express";
import { body, validationResult } from "express-validator";
import { prisma } from "../lib/prisma.js";
import { getOutletId } from "../lib/outlet.js";
import { authenticate, requireRole, type AuthRequest } from "../middleware/auth.js";
import {
  sendEmail,
  sendSms,
  isEmailConfigured,
  isSmsConfigured,
  normalisePhone,
} from "../lib/notifications.js";
import { detectFaults } from "../lib/faults.js";

export const notificationsRouter = Router();

const NOTIFICATION_EMAIL = process.env.NOTIFICATION_EMAIL; // Comma-separated for alerts

notificationsRouter.use(authenticate);

/** Build HTML body for invoice email */
function invoiceEmailHtml(invoice: {
  invoiceNo: string;
  total: unknown;
  dueDate: Date | null;
  status: string;
  items: Array<{ quantity: number; unitPrice: unknown; total: unknown; product: { name: string } }>;
  discount?: unknown;
  surcharge?: unknown;
  subtotal?: unknown;
  taxAmount?: unknown;
}) {
  const total = Number(invoice.total);
  const rows = (invoice.items || []).map(
    (i) =>
      `<tr><td>${i.product.name}</td><td>${i.quantity}</td><td>₹${Number(i.unitPrice).toFixed(2)}</td><td>₹${Number(i.total).toFixed(2)}</td></tr>`
  ).join("");
  const due = invoice.dueDate
    ? new Date(invoice.dueDate).toLocaleDateString("en-IN", { dateStyle: "medium" })
    : "—";
  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><style>table{border-collapse:collapse} th,td{border:1px solid #ddd;padding:8px} th{background:#f5f5f5}</style></head>
<body>
  <h2>Invoice ${invoice.invoiceNo}</h2>
  <p>Status: <strong>${invoice.status}</strong></p>
  <p>Due date: ${due}</p>
  <table>
    <thead><tr><th>Item</th><th>Qty</th><th>Unit price</th><th>Total</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <p><strong>Total: ₹${total.toFixed(2)}</strong></p>
  <p>Thank you for your business.</p>
</body>
</html>`;
}

/** Build short SMS text for invoice */
function invoiceSmsText(invoice: { invoiceNo: string; total: unknown }) {
  const total = Number(invoice.total);
  return `Invoice ${invoice.invoiceNo}: Total ₹${total.toFixed(0)}. Thank you.`;
}

// GET /config - whether email/SMS are configured (for UI)
notificationsRouter.get("/config", (_req, res) => {
  res.json({
    emailConfigured: isEmailConfigured(),
    smsConfigured: isSmsConfigured(),
  });
});

// POST /send-invoice-email - send invoice as email to customer
notificationsRouter.post(
  "/send-invoice-email",
  body("invoiceId").trim().notEmpty(),
  async (req: AuthRequest, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    const outletId = await getOutletId(req.user!.userId, req);
    if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
    const invoice = await prisma.invoice.findFirst({
      where: { id: req.body.invoiceId, outletId },
      include: { customer: true, items: { include: { product: true } } },
    });
    if (!invoice) return res.status(404).json({ error: "Invoice not found" });
    const to = invoice.customer?.email?.trim();
    if (!to) return res.status(400).json({ error: "Customer has no email" });
    const subject = `Invoice ${invoice.invoiceNo} from BetaMind`;
    const result = await sendEmail(to, subject, invoiceEmailHtml(invoice));
    if (!result.ok) return res.status(500).json({ error: result.reason || "Failed to send email" });
    res.json({ ok: true, messageId: result.messageId, to });
  }
);

// POST /send-invoice-sms - send invoice summary via SMS to customer
notificationsRouter.post(
  "/send-invoice-sms",
  body("invoiceId").trim().notEmpty(),
  async (req: AuthRequest, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    const outletId = await getOutletId(req.user!.userId, req);
    if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
    const invoice = await prisma.invoice.findFirst({
      where: { id: req.body.invoiceId, outletId },
      include: { customer: true },
    });
    if (!invoice) return res.status(404).json({ error: "Invoice not found" });
    const to = normalisePhone(invoice.customer?.phone);
    if (!to) return res.status(400).json({ error: "Customer has no valid phone number" });
    const result = await sendSms(to, invoiceSmsText(invoice));
    if (!result.ok) return res.status(500).json({ error: result.reason || "Failed to send SMS" });
    res.json({ ok: true, sid: result.sid, to });
  }
);

// POST /payment-reminders - send reminders for overdue invoices (email and/or SMS per customer)
notificationsRouter.post(
  "/payment-reminders",
  body("outletId").optional().trim(),
  async (req: AuthRequest, res) => {
    const outletId = (req.body.outletId as string) || (await getOutletId(req.user!.userId, req));
    if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const overdue = await prisma.invoice.findMany({
      where: {
        outletId,
        status: { in: ["PENDING", "PARTIAL"] },
        dueDate: { lt: today },
      },
      include: { customer: true, items: { include: { product: true } } },
    });
    const results: { invoiceId: string; email?: string; sms?: string; error?: string }[] = [];
    for (const inv of overdue) {
      const emailTo = inv.customer?.email?.trim();
      const phone = normalisePhone(inv.customer?.phone);
      const subject = `Payment reminder: Invoice ${inv.invoiceNo}`;
      const bodyText = `Please pay ₹${Number(inv.total).toFixed(0)} for Invoice ${inv.invoiceNo}. Due date was ${inv.dueDate ? new Date(inv.dueDate).toLocaleDateString("en-IN") : "—"}. Thank you.`;
      const entry: (typeof results)[0] = { invoiceId: inv.id };
      if (emailTo && isEmailConfigured()) {
        const r = await sendEmail(emailTo, subject, `<p>${bodyText.replace(/\n/g, "<br>")}</p>`);
        if (r.ok) entry.email = emailTo; else entry.error = r.reason;
      }
      if (phone && isSmsConfigured()) {
        const r = await sendSms(phone, `Reminder: Invoice ${inv.invoiceNo} - ₹${Number(inv.total).toFixed(0)} due. Please pay.`);
        if (r.ok) entry.sms = phone; else if (!entry.error) entry.error = r.reason;
      }
      if (!emailTo && !phone) entry.error = "No customer email or phone";
      results.push(entry);
    }
    res.json({ sent: results.filter((r) => r.email || r.sms).length, total: overdue.length, results });
  }
);

// POST /fault-alert - send fault summary to NOTIFICATION_EMAIL (Admin/Accountant)
notificationsRouter.post(
  "/fault-alert",
  requireRole("ADMIN", "ACCOUNTANT"),
  body("hours").optional().isInt({ min: 1, max: 168 }).toInt(),
  async (req: AuthRequest, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: { companyId: true },
    });
    if (!user?.companyId) return res.status(400).json({ error: "No company" });
    const hours = Number(req.body.hours) || 24;
    const from = new Date(Date.now() - hours * 60 * 60 * 1000);
    const faults = await detectFaults({ companyId: user.companyId, from });
    const emails = (NOTIFICATION_EMAIL || "")
      .split(",")
      .map((e) => e.trim())
      .filter(Boolean);
    if (emails.length === 0)
      return res.status(400).json({ error: "NOTIFICATION_EMAIL not set; cannot send fault alert" });
    const lines = faults.map((f) => `[${f.severity}] ${f.outletName}: ${f.summary}`);
    const html = `<h2>Fault & Mismatch Alerts</h2><p>${faults.length} fault(s) in the last ${hours}h.</p><ul>${lines.map((l) => `<li>${l}</li>`).join("")}</ul>`;
    const subject = `BetaMind: ${faults.length} fault(s) detected`;
    let sent = 0;
    for (const to of emails) {
      const r = await sendEmail(to, subject, html);
      if (r.ok) sent++;
    }
    res.json({ ok: true, faultsCount: faults.length, sentTo: sent, recipients: emails.length });
  }
);

// POST /daily-closing - send daily closing summary to NOTIFICATION_EMAIL
notificationsRouter.post(
  "/daily-closing",
  requireRole("ADMIN", "ACCOUNTANT", "STAFF"),
  body("closingId").optional().trim(),
  body("date").optional().isISO8601(),
  async (req: AuthRequest, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return res.status(400).json({ errors: errors.array() });
    const outletId = await getOutletId(req.user!.userId, req);
    if (!outletId) return res.status(400).json({ error: "No outlet assigned" });
    let closing: { id: string; date: Date; expectedCash: unknown; actualCash: unknown; variance: unknown; outlet?: { name: string } } | null = null;
    if (req.body.closingId) {
      closing = await prisma.dailyClosing.findFirst({
        where: { id: req.body.closingId, outletId },
        include: { outlet: { select: { name: true } } },
      });
    } else if (req.body.date) {
      const d = new Date(req.body.date);
      d.setHours(0, 0, 0, 0);
      closing = await prisma.dailyClosing.findUnique({
        where: { outletId_date: { outletId, date: d } },
        include: { outlet: { select: { name: true } } },
      });
    }
    if (!closing) return res.status(404).json({ error: "Closing not found" });
    const emails = (NOTIFICATION_EMAIL || "")
      .split(",")
      .map((e) => e.trim())
      .filter(Boolean);
    if (emails.length === 0)
      return res.status(400).json({ error: "NOTIFICATION_EMAIL not set; cannot send daily closing" });
    const outletName = (closing as any).outlet?.name || "Outlet";
    const dateStr = new Date(closing.date).toLocaleDateString("en-IN", { dateStyle: "medium" });
    const variance = Number(closing.variance);
    const html = `
      <h2>Daily Closing Report</h2>
      <p><strong>${outletName}</strong> — ${dateStr}</p>
      <p>Expected cash: ₹${Number(closing.expectedCash).toFixed(2)}</p>
      <p>Actual cash: ₹${Number(closing.actualCash).toFixed(2)}</p>
      <p>Variance: ₹${variance.toFixed(2)} ${variance >= 0 ? "" : "(shortage)"}</p>
    `;
    const subject = `BetaMind Daily Closing: ${outletName} — ${dateStr}`;
    let sent = 0;
    for (const to of emails) {
      const r = await sendEmail(to, subject, html);
      if (r.ok) sent++;
    }
    res.json({ ok: true, sentTo: sent, recipients: emails.length });
  }
);
