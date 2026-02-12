/**
 * Notification delivery: email (nodemailer) and SMS (Twilio).
 * If env vars are not set, operations no-op and return { ok: false, reason }.
 */

import nodemailer from "nodemailer";
import twilio from "twilio";

const FROM_EMAIL = process.env.FROM_EMAIL || process.env.SMTP_USER;
const SMTP_HOST = process.env.SMTP_HOST;
const SMTP_PORT = process.env.SMTP_PORT ? parseInt(process.env.SMTP_PORT, 10) : 587;
const SMTP_USER = process.env.SMTP_USER;
const SMTP_PASS = process.env.SMTP_PASS;

const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const TWILIO_PHONE = process.env.TWILIO_PHONE_NUMBER || process.env.TWILIO_PHONE;

/** Whether email can be sent (SMTP configured). */
export function isEmailConfigured(): boolean {
  return !!(SMTP_HOST && SMTP_USER && SMTP_PASS && FROM_EMAIL);
}

/** Whether SMS can be sent (Twilio configured). */
export function isSmsConfigured(): boolean {
  return !!(TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN && TWILIO_PHONE);
}

export interface SendEmailResult {
  ok: boolean;
  messageId?: string;
  reason?: string;
}

/** Send an email. No-op if SMTP not configured. */
export async function sendEmail(
  to: string,
  subject: string,
  html: string,
  text?: string
): Promise<SendEmailResult> {
  if (!isEmailConfigured()) {
    console.warn("[Notifications] Email not configured (SMTP_* / FROM_EMAIL). Skipping send.");
    return { ok: false, reason: "Email not configured" };
  }
  try {
    const transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: SMTP_PORT,
      secure: SMTP_PORT === 465,
      auth: { user: SMTP_USER!, pass: SMTP_PASS! },
    });
    const info = await transporter.sendMail({
      from: FROM_EMAIL!,
      to,
      subject,
      html,
      text: text || html.replace(/<[^>]+>/g, ""),
    });
    return { ok: true, messageId: info.messageId };
  } catch (err: any) {
    console.error("[Notifications] sendEmail error:", err?.message || err);
    return { ok: false, reason: err?.message || "Send failed" };
  }
}

export interface SendSmsResult {
  ok: boolean;
  sid?: string;
  reason?: string;
}

/** Send an SMS. No-op if Twilio not configured. */
export async function sendSms(to: string, message: string): Promise<SendSmsResult> {
  if (!isSmsConfigured()) {
    console.warn("[Notifications] SMS not configured (TWILIO_*). Skipping send.");
    return { ok: false, reason: "SMS not configured" };
  }
  try {
    const client = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);
    const msg = await client.messages.create({
      body: message,
      from: TWILIO_PHONE!,
      to: to.replace(/\s/g, "").startsWith("+") ? to : `+91${to.replace(/\D/g, "").slice(-10)}`,
    });
    return { ok: true, sid: msg.sid };
  } catch (err: any) {
    console.error("[Notifications] sendSms error:", err?.message || err);
    return { ok: false, reason: err?.message || "Send failed" };
  }
}

/** Normalise Indian phone for SMS: ensure +91 prefix, digits only except +. */
export function normalisePhone(phone: string | null | undefined): string | null {
  if (!phone || typeof phone !== "string") return null;
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 10) return null;
  const num = digits.slice(-10);
  return `+91${num}`;
}

/** Send daily closing notification to NOTIFICATION_EMAIL. No-op if not configured. */
export async function sendDailyClosingNotification(closing: {
  date: Date;
  expectedCash: unknown;
  actualCash: unknown;
  variance: unknown;
  outlet?: { name: string };
}): Promise<SendEmailResult> {
  const emails = (process.env.NOTIFICATION_EMAIL || "")
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);
  if (emails.length === 0 || !isEmailConfigured()) return { ok: false, reason: "Not configured" };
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
  for (const to of emails) {
    const r = await sendEmail(to, subject, html);
    if (!r.ok) return r;
  }
  return { ok: true };
}
