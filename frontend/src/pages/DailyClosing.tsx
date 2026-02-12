import { useState, useEffect } from "react";
import Layout from "../components/Layout";
import { useAuth } from "../hooks/useAuth";
import { fetchWithAuth } from "../lib/api";

interface Closing {
  id: string;
  date: string;
  expectedCash: string;
  actualCash: string;
  variance: string;
  expectedUpi?: string;
  expectedCard?: string;
  expectedBank?: string;
  actualUpi?: string;
  actualCard?: string;
  actualBank?: string;
  varianceUpi?: string;
  varianceCard?: string;
  varianceBank?: string;
  isLocked: boolean;
  closedAt?: string;
  notes?: string;
}

interface TallyExpected {
  date: string;
  expected: { CASH: number; UPI: number; CARD: number; BANK: number; OTHER: number };
  total: number;
}

interface CompanyOutletTally {
  outletId: string;
  outletName: string;
  expected: Record<string, number>;
  totalExpected: number;
  closing: {
    actualCash: number;
    actualUpi: number;
    actualCard: number;
    actualBank: number;
    variance: number;
    isLocked: boolean;
  } | null;
}

export default function DailyClosing() {
  const [closings, setClosings] = useState<Closing[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [tally, setTally] = useState<TallyExpected | null>(null);
  const [actualCash, setActualCash] = useState("");
  const [actualUpi, setActualUpi] = useState("");
  const [actualCard, setActualCard] = useState("");
  const [actualBank, setActualBank] = useState("");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [companyTally, setCompanyTally] = useState<{ outlets: CompanyOutletTally[] } | null>(null);
  const [view, setView] = useState<"outlet" | "company">("outlet");
  const { getHeaders, outlets, user } = useAuth();

  const loadClosings = () => {
    fetchWithAuth("/api/daily-closing", { headers: getHeaders() })
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => setClosings(Array.isArray(data) ? data : []))
      .catch(() => setClosings([]));
  };

  useEffect(() => {
    loadClosings();
  }, [getHeaders]);

  useEffect(() => {
    if (!showForm) return;
    fetchWithAuth(`/api/daily-closing/tally?date=${date}`, { headers: getHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then(setTally)
      .catch(() => setTally(null));
    setActualCash("");
    setActualUpi("");
    setActualCard("");
    setActualBank("");
  }, [showForm, date, getHeaders]);

  useEffect(() => {
    if (outlets.length <= 1 || view !== "company") return;
    fetchWithAuth(`/api/daily-closing/company?date=${date}`, { headers: getHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then(setCompanyTally)
      .catch(() => setCompanyTally(null));
  }, [outlets.length, view, date, getHeaders]);

  const submitClosing = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetchWithAuth("/api/daily-closing", {
        method: "POST",
        headers: getHeaders(),
        body: JSON.stringify({
          date,
          actualCash: actualCash !== "" ? parseFloat(actualCash) : (tally?.expected.CASH ?? 0),
          actualUpi: actualUpi !== "" ? parseFloat(actualUpi) : undefined,
          actualCard: actualCard !== "" ? parseFloat(actualCard) : undefined,
          actualBank: actualBank !== "" ? parseFloat(actualBank) : undefined,
          notes: notes || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setClosings((prev) => [data, ...prev.filter((c) => c.date !== date)]);
      setShowForm(false);
      setNotes("");
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed");
    } finally {
      setLoading(false);
    }
  };

  const lockClosing = async (id: string) => {
    if (!confirm("Lock this day? You won't be able to add invoices or payments for this date.")) return;
    try {
      const res = await fetchWithAuth(`/api/daily-closing/${id}/lock`, {
        method: "PATCH",
        headers: getHeaders(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setClosings((prev) => prev.map((c) => (c.id === id ? { ...c, isLocked: true } : c)));
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed");
    }
  };

  const formatCurrency = (n: number | string) =>
    new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
      typeof n === "string" ? parseFloat(n) || 0 : Number(n) || 0
    );
  const formatDate = (s: string) => new Date(s).toLocaleDateString("en-IN");

  const modes = [
    { key: "CASH", label: "Cash", color: "emerald" },
    { key: "UPI", label: "UPI", color: "blue" },
    { key: "CARD", label: "Card", color: "violet" },
    { key: "BANK", label: "Bank", color: "amber" },
    { key: "OTHER", label: "Other", color: "slate" },
  ] as const;

  return (
    <Layout>
      <div className="p-8">
        <div className="flex justify-between items-center mb-6 flex-wrap gap-2">
          <h1 className="text-2xl font-bold text-slate-800">Daily Tally & Reconciliation</h1>
          <div className="flex gap-2">
            {outlets.length > 1 && (
              <>
                <button
                  onClick={() => setView("outlet")}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium ${
                    view === "outlet" ? "bg-brand-600 text-white" : "bg-slate-200 text-slate-700"
                  }`}
                >
                  Current outlet
                </button>
                <button
                  onClick={() => setView("company")}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium ${
                    view === "company" ? "bg-brand-600 text-white" : "bg-slate-200 text-slate-700"
                  }`}
                >
                  Outlet comparison
                </button>
              </>
            )}
            {view === "outlet" && (
              <button
                onClick={() => setShowForm(!showForm)}
                className="px-4 py-2 rounded-lg bg-brand-600 text-white font-medium hover:bg-brand-500"
              >
                {showForm ? "Cancel" : "+ New Closing"}
              </button>
            )}
          </div>
        </div>

        {view === "company" && outlets.length > 1 ? (
          <div className="space-y-6">
            <div>
              <label className="block text-sm text-slate-600 mb-1">Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="px-4 py-2 rounded-lg border border-slate-200 max-w-xs"
              />
            </div>
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {companyTally?.outlets?.map((o) => (
                <div
                  key={o.outletId}
                  className="p-5 bg-white rounded-xl shadow-sm border border-slate-200"
                >
                  <h3 className="font-semibold text-slate-800 mb-3">{o.outletName}</h3>
                  <div className="space-y-2 text-sm">
                    {modes.map((m) => (
                      <div key={m.key} className="flex justify-between">
                        <span className="text-slate-600">{m.label}</span>
                        <span className="font-medium">
                          {formatCurrency(o.expected[m.key] ?? 0)}
                          {o.closing && (
                            <span className="ml-1 text-slate-500">
                              (actual: {formatCurrency(
                                m.key === "CASH" ? o.closing.actualCash :
                                m.key === "UPI" ? o.closing.actualUpi :
                                m.key === "CARD" ? o.closing.actualCard :
                                o.closing.actualBank
                              )})
                            </span>
                          )}
                        </span>
                      </div>
                    ))}
                    <div className="border-t pt-2 mt-2 flex justify-between font-medium">
                      <span>Total</span>
                      <span>{formatCurrency(o.totalExpected)}</span>
                    </div>
                    {o.closing && (
                      <div className="flex justify-between">
                        <span>Variance</span>
                        <span
                          className={
                            o.closing.variance > 0
                              ? "text-emerald-600"
                              : o.closing.variance < 0
                              ? "text-red-600"
                              : ""
                          }
                        >
                          {o.closing.variance >= 0 ? "+" : ""}
                          {formatCurrency(o.closing.variance)}
                        </span>
                      </div>
                    )}
                    {o.closing?.isLocked && (
                      <span className="inline-block px-2 py-0.5 rounded text-xs bg-slate-100 text-slate-600">
                        Locked
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <>
            {showForm && (
              <form
                onSubmit={submitClosing}
                className="mb-6 p-6 bg-white rounded-xl shadow-sm border border-slate-200 max-w-2xl"
              >
                <h2 className="font-semibold text-slate-800 mb-4">Daily closing workflow</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                  <div>
                    <label className="block text-sm text-slate-600 mb-1">Date</label>
                    <input
                      type="date"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      className="w-full px-4 py-2 rounded-lg border border-slate-200"
                      required
                    />
                  </div>
                </div>

                {tally && (
                  <div className="mb-6 p-4 bg-slate-50 rounded-lg">
                    <h3 className="text-sm font-medium text-slate-700 mb-3">
                      Expected (from payments)
                    </h3>
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-sm">
                      {modes.map((m) => (
                        <div key={m.key}>
                          <span className="text-slate-500">{m.label}:</span>{" "}
                          {formatCurrency(tally.expected[m.key] ?? 0)}
                        </div>
                      ))}
                    </div>
                    <p className="mt-2 font-medium text-slate-800">
                      Total: {formatCurrency(tally.total)}
                    </p>
                  </div>
                )}

                <h3 className="text-sm font-medium text-slate-700 mb-3">Actual (enter counts)</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                  <div>
                    <label className="block text-sm text-slate-600 mb-1">Cash</label>
                    <input
                      type="number"
                      step="0.01"
                      value={actualCash}
                      onChange={(e) => setActualCash(e.target.value)}
                      placeholder={tally ? String(tally.expected.CASH ?? 0) : "0"}
                      className="w-full px-4 py-2 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block text-sm text-slate-600 mb-1">UPI</label>
                    <input
                      type="number"
                      step="0.01"
                      value={actualUpi}
                      onChange={(e) => setActualUpi(e.target.value)}
                      placeholder={tally ? String(tally.expected.UPI ?? 0) : "0"}
                      className="w-full px-4 py-2 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block text-sm text-slate-600 mb-1">Card</label>
                    <input
                      type="number"
                      step="0.01"
                      value={actualCard}
                      onChange={(e) => setActualCard(e.target.value)}
                      placeholder={tally ? String(tally.expected.CARD ?? 0) : "0"}
                      className="w-full px-4 py-2 rounded-lg border border-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block text-sm text-slate-600 mb-1">Bank</label>
                    <input
                      type="number"
                      step="0.01"
                      value={actualBank}
                      onChange={(e) => setActualBank(e.target.value)}
                      placeholder={tally ? String(tally.expected.BANK ?? 0) : "0"}
                      className="w-full px-4 py-2 rounded-lg border border-slate-200"
                    />
                  </div>
                </div>

                <div className="mb-4">
                  <label className="block text-sm text-slate-600 mb-1">Notes</label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full px-4 py-2 rounded-lg border border-slate-200"
                    placeholder="Optional"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="px-4 py-2 rounded-lg bg-brand-600 text-white font-medium disabled:opacity-50"
                >
                  {loading ? "Saving..." : "Save closing"}
                </button>
              </form>
            )}

            <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
              <table className="w-full">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium text-slate-600">Date</th>
                    <th className="text-right px-4 py-3 font-medium text-slate-600">Expected</th>
                    <th className="text-right px-4 py-3 font-medium text-slate-600">Actual</th>
                    <th className="text-right px-4 py-3 font-medium text-slate-600">Variance</th>
                    <th className="text-left px-4 py-3 font-medium text-slate-600">Status</th>
                    <th className="text-left px-4 py-3 font-medium text-slate-600">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {closings.map((c) => {
                    const v = parseFloat(c.variance);
                    return (
                      <tr key={c.id} className="border-b border-slate-100 hover:bg-slate-50">
                        <td className="px-4 py-3 font-medium text-slate-800">
                          {formatDate(c.date)}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-600">
                          {formatCurrency(c.expectedCash)}
                        </td>
                        <td className="px-4 py-3 text-right text-slate-600">
                          {formatCurrency(c.actualCash)}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-medium ${
                            v > 0 ? "text-emerald-600" : v < 0 ? "text-red-600" : "text-slate-600"
                          }`}
                        >
                          {v > 0 ? "+" : ""}
                          {formatCurrency(c.variance)}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`px-2 py-0.5 rounded text-xs font-medium ${
                              c.isLocked ? "bg-slate-100 text-slate-600" : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {c.isLocked ? "Locked" : "Open"}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {!c.isLocked && user?.role === "ADMIN" && (
                            <button
                              onClick={() => lockClosing(c.id)}
                              className="text-sm text-brand-600 hover:text-brand-500"
                            >
                              Lock
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Layout>
  );
}
