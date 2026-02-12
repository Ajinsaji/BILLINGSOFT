import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import Layout from "../components/Layout";
import { useAuth } from "../hooks/useAuth";
import { fetchWithAuth } from "../lib/api";

function formatCurrency(n: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);
}

const FAULT_TYPE_LABELS: Record<string, string> = {
  MISSING_PAYMENT: "Missing payment",
  PAID_WITHOUT_RECORD: "Paid without record",
  EDITED_INVOICE: "Edited invoice",
  INVENTORY_MISMATCH: "Inventory mismatch",
  DAILY_CLOSING_SHORTAGE: "Cash shortage",
  DAILY_CLOSING_EXCESS: "Cash excess",
};

function scoreColor(score: number) {
  if (score >= 80) return "text-emerald-600 bg-emerald-50 border-emerald-200";
  if (score >= 50) return "text-amber-600 bg-amber-50 border-amber-200";
  return "text-red-600 bg-red-50 border-red-200";
}

export default function Benchmarks() {
  const { getHeaders, user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<{
    dailyTrustScore: { score: number; outletId: string; label: string };
    staffReliability: { userId: string; name: string; email: string; score: number; invoiceCount: number; paymentCount: number; editCount: number; faultCount: number }[];
    outletScores: { outletId: string; outletName: string; score: number; recentSales: number; previousSales: number; growthPercent: number; varianceDays: number; faultCount: number }[];
    bestOutletBenchmark: {
      best: { outletId: string; outletName: string; score: number } | null;
      comparison: { outletId: string; outletName: string; score: number; vsBest: number; isBest: boolean; recentSales: number; growthPercent: number; varianceDays: number; faultCount: number }[];
    };
    errorTracking: { last7Days: number; last30Days: number; byType: { type: string; count: number }[]; currentOpen: number; resolvedNote: string };
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canView = user?.role === "ADMIN" || user?.role === "ACCOUNTANT";

  useEffect(() => {
    if (!canView) return;
    setLoading(true);
    setError(null);
    fetchWithAuth("/api/benchmarks", { headers: getHeaders() })
      .then((r) => {
        if (!r.ok) throw new Error("Failed to load");
        return r.json();
      })
      .then(setData)
      .catch(() => setError("Could not load benchmarks."))
      .finally(() => setLoading(false));
  }, [getHeaders, canView]);

  if (!canView) {
    return (
      <Layout>
        <div className="p-8">
          <p className="text-slate-600">You need Admin or Accountant role to view Trust & Benchmark.</p>
        </div>
      </Layout>
    );
  }

  if (loading) {
    return (
      <Layout>
        <div className="p-8">
          <h1 className="text-2xl font-bold text-slate-800 mb-6">Trust Score & Performance Benchmarking</h1>
          <div className="animate-pulse space-y-6">
            <div className="h-32 bg-slate-200 rounded-xl" />
            <div className="h-64 bg-slate-200 rounded-xl" />
          </div>
        </div>
      </Layout>
    );
  }

  if (error || !data) {
    return (
      <Layout>
        <div className="p-8">
          <h1 className="text-2xl font-bold text-slate-800 mb-6">Trust Score & Performance Benchmarking</h1>
          <div className="p-8 bg-amber-50 border border-amber-200 rounded-xl text-amber-800">{error ?? "No data."}</div>
        </div>
      </Layout>
    );
  }

  const { dailyTrustScore, staffReliability, bestOutletBenchmark, errorTracking } = data;

  return (
    <Layout>
      <div className="p-8">
        <h1 className="text-2xl font-bold text-slate-800 mb-2">Trust Score & Performance Benchmarking</h1>
        <p className="text-slate-600 mb-6">Daily trust score, staff reliability, outlet performance, and error tracking.</p>

        <div className="space-y-8">
          {/* Daily business trust score */}
          <section className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
            <h2 className="text-lg font-semibold text-slate-800 mb-4">Daily business trust score</h2>
            <div className={`inline-flex items-center gap-4 px-6 py-4 rounded-xl border-2 ${scoreColor(dailyTrustScore.score)}`}>
              <span className="text-4xl font-bold">{dailyTrustScore.score}</span>
              <div>
                <p className="font-medium">/ 100</p>
                <p className="text-sm opacity-90">Trust level: {dailyTrustScore.label}</p>
              </div>
            </div>
            <p className="mt-3 text-sm text-slate-500">Based on current outlet: faults, cash variance, and overdue invoices.</p>
          </section>

          {/* Staff reliability score */}
          <section className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
            <h2 className="text-lg font-semibold text-slate-800 mb-4">Staff reliability score</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium text-slate-600">Staff</th>
                    <th className="text-right px-4 py-3 font-medium text-slate-600">Score</th>
                    <th className="text-right px-4 py-3 font-medium text-slate-600">Invoices</th>
                    <th className="text-right px-4 py-3 font-medium text-slate-600">Payments</th>
                    <th className="text-right px-4 py-3 font-medium text-slate-600">Edits</th>
                    <th className="text-right px-4 py-3 font-medium text-slate-600">Faults</th>
                  </tr>
                </thead>
                <tbody>
                  {staffReliability.map((s) => (
                    <tr key={s.userId} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-800">{s.name}</td>
                      <td className={`px-4 py-3 text-right font-semibold ${scoreColor(s.score).split(" ")[0]}`}>{s.score}</td>
                      <td className="px-4 py-3 text-right text-slate-600">{s.invoiceCount}</td>
                      <td className="px-4 py-3 text-right text-slate-600">{s.paymentCount}</td>
                      <td className="px-4 py-3 text-right text-slate-600">{s.editCount}</td>
                      <td className="px-4 py-3 text-right text-slate-600">{s.faultCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-slate-500">Last 30 days. Score reflects invoices & payments (positive) vs edits & faults (negative).</p>
          </section>

          {/* Outlet performance & benchmark best vs others */}
          <section className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
            <h2 className="text-lg font-semibold text-slate-800 mb-4">Outlet performance score & benchmark</h2>
            <p className="text-sm text-slate-600 mb-4">Best outlet vs others (by score: growth, variance, faults).</p>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium text-slate-600">Outlet</th>
                    <th className="text-right px-4 py-3 font-medium text-slate-600">Score</th>
                    <th className="text-right px-4 py-3 font-medium text-slate-600">vs Best</th>
                    <th className="text-right px-4 py-3 font-medium text-slate-600">Sales (30d)</th>
                    <th className="text-right px-4 py-3 font-medium text-slate-600">Growth %</th>
                    <th className="text-right px-4 py-3 font-medium text-slate-600">Variance days</th>
                    <th className="text-right px-4 py-3 font-medium text-slate-600">Faults</th>
                  </tr>
                </thead>
                <tbody>
                  {bestOutletBenchmark.comparison.map((o) => (
                    <tr key={o.outletId} className={`border-b border-slate-100 hover:bg-slate-50 ${o.isBest ? "bg-emerald-50/50" : ""}`}>
                      <td className="px-4 py-3 font-medium text-slate-800">
                        {o.outletName}
                        {o.isBest && <span className="ml-2 text-xs font-semibold text-emerald-600">Best</span>}
                      </td>
                      <td className={`px-4 py-3 text-right font-semibold ${scoreColor(o.score).split(" ")[0]}`}>{o.score}</td>
                      <td className="px-4 py-3 text-right text-slate-600">{o.vsBest.toFixed(0)}%</td>
                      <td className="px-4 py-3 text-right text-slate-600">{formatCurrency(o.recentSales)}</td>
                      <td className="px-4 py-3 text-right text-slate-600">{o.growthPercent > 0 ? "+" : ""}{o.growthPercent}%</td>
                      <td className="px-4 py-3 text-right text-slate-600">{o.varianceDays}</td>
                      <td className="px-4 py-3 text-right text-slate-600">{o.faultCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Error frequency & resolution tracking */}
          <section className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
            <h2 className="text-lg font-semibold text-slate-800 mb-4">Error frequency & resolution tracking</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-sm text-slate-500">Last 7 days</p>
                <p className="text-2xl font-bold text-slate-800">{errorTracking.last7Days}</p>
                <p className="text-xs text-slate-500">faults detected</p>
              </div>
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-sm text-slate-500">Last 30 days</p>
                <p className="text-2xl font-bold text-slate-800">{errorTracking.last30Days}</p>
                <p className="text-xs text-slate-500">faults detected</p>
              </div>
              <div className="p-4 rounded-lg bg-amber-50 border border-amber-200">
                <p className="text-sm text-amber-700">Current open</p>
                <p className="text-2xl font-bold text-amber-800">{errorTracking.currentOpen}</p>
                <p className="text-xs text-amber-600">unresolved</p>
              </div>
            </div>
            {errorTracking.byType.length > 0 && (
              <div className="mb-4">
                <p className="text-sm font-medium text-slate-700 mb-2">By type</p>
                <div className="flex flex-wrap gap-2">
                  {errorTracking.byType.map(({ type, count }) => (
                    <span key={type} className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-sm">
                      {FAULT_TYPE_LABELS[type] ?? type}: {count}
                    </span>
                  ))}
                </div>
              </div>
            )}
            <p className="text-sm text-slate-600">{errorTracking.resolvedNote}</p>
            <Link to="/faults" className="inline-block mt-3 text-sm font-medium text-brand-600 hover:text-brand-500">
              View fault detection →
            </Link>
          </section>
        </div>

        <p className="mt-6 text-xs text-slate-500 text-center">Generated from last 30 days. Refresh to update.</p>
      </div>
    </Layout>
  );
}
