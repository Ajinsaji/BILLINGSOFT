import { useState, useEffect } from "react";
import Layout from "../components/Layout";
import { useAuth } from "../hooks/useAuth";
import { fetchWithAuth } from "../lib/api";

interface Config {
  emailConfigured: boolean;
  smsConfigured: boolean;
}

export default function Notifications() {
  const { getHeaders, user } = useAuth();
  const [config, setConfig] = useState<Config | null>(null);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [dailyDate, setDailyDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reminderResult, setReminderResult] = useState<{ sent: number; total: number } | null>(null);

  const isAdminOrAccountant = user?.role === "ADMIN" || user?.role === "ACCOUNTANT";

  useEffect(() => {
    fetchWithAuth("/api/notifications/config", { headers: getHeaders() })
      .then((r) => r.json())
      .then(setConfig)
      .catch(() => setConfig({ emailConfigured: false, smsConfigured: false }))
      .finally(() => setLoading(false));
  }, [getHeaders]);

  const run = async (label: string, fn: () => Promise<Response>) => {
    setAction(label);
    setMessage(null);
    setReminderResult(null);
    try {
      const res = await fn();
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Request failed");
      setMessage({ type: "ok", text: data.ok !== undefined ? "Done." : JSON.stringify(data) });
      if (data.sent !== undefined) setReminderResult({ sent: data.sent, total: data.total });
    } catch (e) {
      setMessage({ type: "err", text: e instanceof Error ? e.message : "Failed" });
    } finally {
      setAction(null);
    }
  };

  const sendPaymentReminders = () =>
    run("Sending reminders...", () =>
      fetchWithAuth("/api/notifications/payment-reminders", {
        method: "POST",
        headers: { ...getHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
    );

  const sendFaultAlert = () =>
    run("Sending fault alert...", () =>
      fetchWithAuth("/api/notifications/fault-alert", {
        method: "POST",
        headers: { ...getHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ hours: 24 }),
      })
    );

  const sendDailyClosingReport = () =>
    run("Sending daily closing...", () =>
      fetchWithAuth("/api/notifications/daily-closing", {
        method: "POST",
        headers: { ...getHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ date: dailyDate }),
      })
    );

  if (loading) {
    return (
      <Layout>
        <div className="p-8">
          <h1 className="text-2xl font-bold text-slate-800 mb-6">Notifications & Communication</h1>
          <div className="animate-pulse h-48 bg-slate-200 rounded-xl" />
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="p-8 max-w-2xl">
        <h1 className="text-2xl font-bold text-slate-800 mb-2">Notifications & Communication</h1>
        <p className="text-slate-600 mb-6">
          Send invoice by email/SMS from the invoice detail page. Use the actions below for reminders and alerts.
        </p>

        {/* Config status */}
        <div className="mb-6 p-4 rounded-xl bg-slate-100 border border-slate-200">
          <h2 className="font-semibold text-slate-800 mb-2">Channel status</h2>
          <ul className="space-y-1 text-sm">
            <li>
              Email (SMTP): {config?.emailConfigured ? (
                <span className="text-emerald-600 font-medium">Configured</span>
              ) : (
                <span className="text-amber-600">Not configured — set SMTP_* and FROM_EMAIL in backend .env</span>
              )}
            </li>
            <li>
              SMS (Twilio): {config?.smsConfigured ? (
                <span className="text-emerald-600 font-medium">Configured</span>
              ) : (
                <span className="text-amber-600">Not configured — set TWILIO_* in backend .env</span>
              )}
            </li>
          </ul>
        </div>

        {/* Payment reminders */}
        <section className="mb-6 p-4 rounded-xl border border-slate-200">
          <h2 className="font-semibold text-slate-800 mb-2">Payment reminders</h2>
          <p className="text-sm text-slate-600 mb-3">
            Send email and/or SMS to customers with overdue invoices (PENDING/PARTIAL).
          </p>
          <button
            onClick={sendPaymentReminders}
            disabled={!!action || (!config?.emailConfigured && !config?.smsConfigured)}
            className="px-4 py-2 rounded-lg bg-brand-600 text-white font-medium hover:bg-brand-500 disabled:opacity-50"
          >
            {action === "Sending reminders..." ? action : "Send payment reminders"}
          </button>
          {reminderResult != null && (
            <p className="mt-2 text-sm text-slate-600">
              Sent to {reminderResult.sent} of {reminderResult.total} overdue invoice(s).
            </p>
          )}
        </section>

        {/* Fault & mismatch alerts — Admin/Accountant */}
        {isAdminOrAccountant && (
          <section className="mb-6 p-4 rounded-xl border border-slate-200">
            <h2 className="font-semibold text-slate-800 mb-2">Fault & mismatch alerts</h2>
            <p className="text-sm text-slate-600 mb-3">
              Send a summary of detected faults in the last 24 hours to NOTIFICATION_EMAIL.
            </p>
            <button
              onClick={sendFaultAlert}
              disabled={!!action || !config?.emailConfigured}
              className="px-4 py-2 rounded-lg bg-amber-600 text-white font-medium hover:bg-amber-500 disabled:opacity-50"
            >
              {action === "Sending fault alert..." ? action : "Send fault alert"}
            </button>
          </section>
        )}

        {/* Daily closing notification */}
        <section className="mb-6 p-4 rounded-xl border border-slate-200">
          <h2 className="font-semibold text-slate-800 mb-2">Daily closing report</h2>
          <p className="text-sm text-slate-600 mb-3">
            Send the daily closing summary for your outlet to NOTIFICATION_EMAIL. (Closing is also sent automatically when you submit daily closing.)
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="date"
              value={dailyDate}
              onChange={(e) => setDailyDate(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-200"
            />
            <button
              onClick={sendDailyClosingReport}
              disabled={!!action || !config?.emailConfigured}
              className="px-4 py-2 rounded-lg bg-slate-700 text-white font-medium hover:bg-slate-600 disabled:opacity-50"
            >
              {action === "Sending daily closing..." ? action : "Send daily closing report"}
            </button>
          </div>
        </section>

        {message && (
          <div
            className={`p-3 rounded-lg text-sm ${message.type === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"}`}
          >
            {message.text}
          </div>
        )}

        <p className="mt-6 text-xs text-slate-500">
          Configure NOTIFICATION_EMAIL (comma-separated) in the backend for fault alerts and daily closing. Invoice delivery uses the customer&apos;s email/phone from the invoice.
        </p>
      </div>
    </Layout>
  );
}
