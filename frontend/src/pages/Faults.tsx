import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import Layout from "../components/Layout";
import { useAuth } from "../hooks/useAuth";
import { fetchWithAuth } from "../lib/api";

type FaultType =
  | "MISSING_PAYMENT"
  | "PAID_WITHOUT_RECORD"
  | "EDITED_INVOICE"
  | "INVENTORY_MISMATCH"
  | "DAILY_CLOSING_SHORTAGE"
  | "DAILY_CLOSING_EXCESS";

interface Fault {
  id: string;
  type: FaultType;
  severity: "HIGH" | "MEDIUM" | "LOW";
  outletId: string;
  outletName: string;
  entityType: string;
  entityId: string | null;
  summary: string;
  explanation: string;
  solution: string;
  userId: string | null;
  userName: string | null;
  detectedAt: string;
  metadata: Record<string, unknown>;
}

const TYPE_LABELS: Record<FaultType, string> = {
  MISSING_PAYMENT: "Missing payment",
  PAID_WITHOUT_RECORD: "Paid without record",
  EDITED_INVOICE: "Edited invoice",
  INVENTORY_MISMATCH: "Inventory mismatch",
  DAILY_CLOSING_SHORTAGE: "Cash shortage",
  DAILY_CLOSING_EXCESS: "Cash excess",
};

export default function Faults() {
  const [faults, setFaults] = useState<Fault[]>([]);
  const [loading, setLoading] = useState(true);
  const [outlets, setOutlets] = useState<{ id: string; name: string }[]>([]);
  const [users, setUsers] = useState<{ id: string; name: string }[]>([]);
  const [outletId, setOutletId] = useState("");
  const [userId, setUserId] = useState("");
  const [type, setType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { getHeaders } = useAuth();

  useEffect(() => {
    fetchWithAuth("/api/outlets", { headers: getHeaders() })
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => setOutlets(Array.isArray(data) ? data : []))
      .catch(() => setOutlets([]));
    fetchWithAuth("/api/users", { headers: getHeaders() })
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => setUsers(Array.isArray(data) ? data : []))
      .catch(() => setUsers([]));
  }, [getHeaders]);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (outletId) params.set("outletId", outletId);
    if (userId) params.set("userId", userId);
    if (type) params.set("type", type);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    params.set("limit", "100");
    fetchWithAuth(`/api/faults?${params}`, { headers: getHeaders() })
      .then((r) => (r.ok ? r.json() : { faults: [] }))
      .then((data) => setFaults(data.faults ?? []))
      .catch(() => setFaults([]))
      .finally(() => setLoading(false));
  }, [outletId, userId, type, from, to, getHeaders]);

  const formatDate = (s: string) =>
    new Date(s).toLocaleString("en-IN", {
      dateStyle: "short",
      timeStyle: "short",
    });

  const severityColor = (s: string) =>
    s === "HIGH" ? "bg-red-100 text-red-800" : s === "MEDIUM" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-700";

  return (
    <Layout>
      <div className="p-8">
        <h1 className="text-2xl font-bold text-slate-800 mb-6">AI Fault Detection & Root Cause Analysis</h1>

        <div className="mb-6 p-4 bg-white rounded-xl shadow-sm border border-slate-200">
          <h2 className="text-sm font-medium text-slate-700 mb-3">Filters</h2>
          <div className="flex flex-wrap gap-4 items-end">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Outlet</label>
              <select
                value={outletId}
                onChange={(e) => setOutletId(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-200 text-sm"
              >
                <option value="">All outlets</option>
                {outlets.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Staff</label>
              <select
                value={userId}
                onChange={(e) => setUserId(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-200 text-sm"
              >
                <option value="">All staff</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Fault type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-200 text-sm"
              >
                <option value="">All types</option>
                {(Object.entries(TYPE_LABELS) as [FaultType, string][]).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">From</label>
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">To</label>
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-200 text-sm"
              />
            </div>
          </div>
        </div>

        {loading ? (
          <div className="animate-pulse space-y-4">
            <div className="h-24 bg-slate-200 rounded-xl" />
            <div className="h-64 bg-slate-200 rounded-xl" />
          </div>
        ) : faults.length === 0 ? (
          <div className="p-12 text-center bg-white rounded-xl border border-slate-200 text-slate-500">
            No faults detected for the selected filters.
          </div>
        ) : (
          <div className="space-y-4">
            {faults.map((f) => (
              <div
                key={f.id}
                className="p-5 bg-white rounded-xl shadow-sm border border-slate-200 hover:shadow-md transition-shadow"
              >
                <div className="flex flex-wrap items-start justify-between gap-4 mb-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`px-2 py-0.5 rounded text-xs font-medium ${severityColor(f.severity)}`}>
                      {f.severity}
                    </span>
                    <span className="px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-700">
                      {TYPE_LABELS[f.type]}
                    </span>
                    <span className="text-sm text-slate-500">{f.outletName}</span>
                    {f.userName && (
                      <span className="text-sm text-slate-500">• {f.userName}</span>
                    )}
                  </div>
                  <span className="text-sm text-slate-500">{formatDate(f.detectedAt)}</span>
                </div>
                <p className="font-medium text-slate-800 mb-1">{f.summary}</p>
                <p className="text-sm text-slate-600">{f.explanation}</p>
                {f.solution && (
                  <div className="mt-3 p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                    <p className="text-xs font-semibold text-emerald-800 uppercase tracking-wide mb-1">Suggested solution</p>
                    <p className="text-sm text-emerald-900">{f.solution}</p>
                  </div>
                )}
                {f.entityType === "Invoice" && f.entityId && (
                  <Link
                    to={`/invoices/${f.entityId}`}
                    className="inline-block mt-3 text-sm text-brand-600 hover:text-brand-500"
                  >
                    View invoice →
                  </Link>
                )}
                {f.entityType === "Product" && f.entityId && (
                  <Link
                    to={`/products?highlight=${f.entityId}`}
                    className="inline-block mt-3 text-sm text-brand-600 hover:text-brand-500"
                  >
                    View product →
                  </Link>
                )}
                {f.entityType === "DailyClosing" && (
                  <Link
                    to="/daily-closing"
                    className="inline-block mt-3 text-sm text-brand-600 hover:text-brand-500"
                  >
                    View daily closing →
                  </Link>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Layout>
  );
}
