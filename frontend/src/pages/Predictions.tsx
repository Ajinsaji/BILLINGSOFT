import { useState, useEffect, useRef } from "react";
import Layout from "../components/Layout";
import { useAuth } from "../hooks/useAuth";
import { fetchWithAuth } from "../lib/api";
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  ComposedChart,
} from "recharts";

function formatCurrency(n: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);
}

function formatDate(s: string) {
  return new Date(s).toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
}

function formatMonth(s: string) {
  return new Date(s + "-01").toLocaleDateString("en-IN", { month: "short", year: "2-digit" });
}

interface SalesForecast {
  period: string;
  historical: { date?: string; month?: string; sales: number }[];
  forecast: { date?: string; month?: string; predictedSales: number }[];
  horizon: number;
}

interface InventoryItem {
  productId: string;
  name: string;
  unit: string;
  currentStock: number;
  avgDailyConsumption: number;
  daysCover: number;
  suggestedOrder: number;
  lowThreshold: number | null;
}

interface PeakHour {
  hour: number;
  label: string;
  sales: number;
  count: number;
}

interface CashRisk {
  riskLevel: string;
  score: number;
  varianceDays: number;
  totalVarianceAmount: number;
  invoiceEdits: number;
  message: string;
  periodDays: number;
}

interface OutletTrend {
  outletId: string;
  outletName: string;
  recentSales: number;
  previousSales: number;
  changePercent: number;
  trend: "growth" | "decline" | "stable";
}

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export default function Predictions() {
  const { getHeaders, outlets } = useAuth();
  const [loading, setLoading] = useState(true);
  const [salesPeriod, setSalesPeriod] = useState<"daily" | "monthly">("daily");
  const [salesForecast, setSalesForecast] = useState<SalesForecast | null>(null);
  const [inventoryForecast, setInventoryForecast] = useState<InventoryItem[]>([]);
  const [peakHours, setPeakHours] = useState<PeakHour[]>([]);
  const [peakTop, setPeakTop] = useState<{ hour: number; label: string; sales: number; share: number }[]>([]);
  const [cashRisk, setCashRisk] = useState<CashRisk | null>(null);
  const [outletTrends, setOutletTrends] = useState<OutletTrend[]>([]);

  const [chatOpen, setChatOpen] = useState(true);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const showOutletTrends = outlets.length > 1;

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMessages]);

  useEffect(() => {
    setLoading(true);
    const horizon = salesPeriod === "daily" ? 7 : 3;
    Promise.all([
      fetchWithAuth(`/api/predictions/sales?period=${salesPeriod}&horizon=${horizon}`, { headers: getHeaders() }).then((r) => r.ok ? r.json() : null),
      fetchWithAuth("/api/predictions/inventory", { headers: getHeaders() }).then((r) => r.ok ? r.json() : null),
      fetchWithAuth("/api/predictions/peak-hours", { headers: getHeaders() }).then((r) => r.ok ? r.json() : null),
      fetchWithAuth("/api/predictions/cash-risk", { headers: getHeaders() }).then((r) => r.ok ? r.json() : null),
      ...(showOutletTrends ? [fetchWithAuth("/api/predictions/outlet-trends", { headers: getHeaders() }).then((r) => r.ok ? r.json() : null)] : [Promise.resolve(null)]),
    ])
      .then(([salesRes, invRes, peakRes, riskRes, trendsRes]) => {
        setSalesForecast(salesRes ?? null);
        setInventoryForecast(Array.isArray(invRes?.forecast) ? invRes.forecast : []);
        setPeakHours(Array.isArray(peakRes?.hourly) ? peakRes.hourly : []);
        setPeakTop(Array.isArray(peakRes?.peakHours) ? peakRes.peakHours : []);
        setCashRisk(riskRes ?? null);
        setOutletTrends(Array.isArray(trendsRes?.trends) ? trendsRes.trends : []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [getHeaders, salesPeriod, showOutletTrends]);

  const sendChatMessage = async () => {
    const text = chatInput.trim();
    if (!text || chatLoading) return;
    setChatInput("");
    setChatMessages((m) => [...m, { role: "user", content: text }]);
    setChatLoading(true);
    try {
      const history = chatMessages.map((x) => ({ role: x.role, content: x.content }));
      const res = await fetchWithAuth("/api/ai/chat", {
        method: "POST",
        headers: { ...getHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, history, contextHint: "predictions" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setChatMessages((m) => [...m, { role: "assistant", content: data.text }]);
    } catch (err) {
      setChatMessages((m) => [
        ...m,
        { role: "assistant", content: `Error: ${err instanceof Error ? err.message : "Something went wrong"}` },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  const getLabel = (x: { date?: string; month?: string }) => x.date ?? x.month ?? "";
  const salesChartData = salesForecast
    ? [
        ...salesForecast.historical.map((h) => ({
          label: getLabel(h),
          historical: h.sales,
          forecast: null as number | null,
        })),
        ...salesForecast.forecast.map((f) => ({
          label: getLabel(f),
          historical: null as number | null,
          forecast: f.predictedSales,
        })),
      ]
    : [];

  const riskColor = cashRisk?.riskLevel === "HIGH" ? "bg-red-100 border-red-300 text-red-800" : cashRisk?.riskLevel === "MEDIUM" ? "bg-amber-100 border-amber-300 text-amber-800" : "bg-emerald-100 border-emerald-300 text-emerald-800";

  return (
    <Layout>
      <div className="p-8">
        <h1 className="text-2xl font-bold text-slate-800 mb-2">AI-Based Business Predictions</h1>
        <p className="text-slate-600 mb-6">Future sales, inventory needs, peak hours, cash risk, and outlet trends.</p>

        {loading ? (
          <div className="space-y-6">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-64 bg-slate-200 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="space-y-8">
            {/* Future sales prediction */}
            <section className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
              <div className="flex flex-wrap justify-between items-center gap-4 mb-4">
                <h2 className="text-lg font-semibold text-slate-800">Future sales prediction</h2>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setSalesPeriod("daily")}
                    className={`px-3 py-1.5 rounded-lg text-sm font-medium ${salesPeriod === "daily" ? "bg-brand-600 text-white" : "bg-slate-200 text-slate-700"}`}
                  >
                    Next 7 days
                  </button>
                  <button
                    type="button"
                    onClick={() => setSalesPeriod("monthly")}
                    className={`px-3 py-1.5 rounded-lg text-sm font-medium ${salesPeriod === "monthly" ? "bg-brand-600 text-white" : "bg-slate-200 text-slate-700"}`}
                  >
                    Next 3 months
                  </button>
                </div>
              </div>
              {salesChartData.length === 0 ? (
                <p className="text-slate-500 py-8 text-center">No sales data to forecast.</p>
              ) : (
                <ResponsiveContainer width="100%" height={320}>
                  <ComposedChart data={salesChartData} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tickFormatter={salesForecast?.period === "daily" ? formatDate : formatMonth} stroke="#64748b" fontSize={12} />
                    <YAxis tickFormatter={(v) => `₹${v >= 1000 ? (v / 1000).toFixed(0) + "k" : v}`} stroke="#64748b" fontSize={12} />
                    <Tooltip formatter={(value: number) => formatCurrency(value)} labelFormatter={salesForecast?.period === "daily" ? formatDate : formatMonth} />
                    <Legend />
                    <Bar dataKey="historical" name="Historical" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                    <Line type="monotone" dataKey="forecast" name="Predicted" stroke="#0ea5e9" strokeWidth={2} dot={{ r: 4 }} connectNulls={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              )}
            </section>

            {/* Inventory requirement forecasting */}
            <section className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
              <h2 className="text-lg font-semibold text-slate-800 mb-4">Inventory requirement forecasting</h2>
              {inventoryForecast.length === 0 ? (
                <p className="text-slate-500 py-8 text-center">No products or consumption data.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        <th className="text-left px-4 py-3 font-medium text-slate-600">Product</th>
                        <th className="text-right px-4 py-3 font-medium text-slate-600">Current stock</th>
                        <th className="text-right px-4 py-3 font-medium text-slate-600">Avg/day</th>
                        <th className="text-right px-4 py-3 font-medium text-slate-600">Days cover</th>
                        <th className="text-right px-4 py-3 font-medium text-slate-600">Suggested order</th>
                      </tr>
                    </thead>
                    <tbody>
                      {inventoryForecast.slice(0, 20).map((row) => (
                        <tr key={row.productId} className="border-b border-slate-100 hover:bg-slate-50">
                          <td className="px-4 py-3 font-medium text-slate-800">{row.name}</td>
                          <td className="px-4 py-3 text-right text-slate-600">{row.currentStock} {row.unit}</td>
                          <td className="px-4 py-3 text-right text-slate-600">{row.avgDailyConsumption.toFixed(2)}</td>
                          <td className="px-4 py-3 text-right text-slate-600">{row.daysCover}</td>
                          <td className="px-4 py-3 text-right">
                            <span className={row.suggestedOrder > 0 ? "font-semibold text-amber-600" : "text-slate-500"}>
                              {row.suggestedOrder > 0 ? `+${row.suggestedOrder} ${row.unit}` : "—"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {inventoryForecast.length > 20 && (
                    <p className="text-xs text-slate-500 mt-2 px-4">Showing top 20 by suggested order. Rest have no immediate reorder need.</p>
                  )}
                </div>
              )}
            </section>

            {/* Peak business hours */}
            <section className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
              <h2 className="text-lg font-semibold text-slate-800 mb-4">Peak business hours prediction</h2>
              {peakTop.length > 0 && (
                <div className="flex flex-wrap gap-3 mb-4">
                  <span className="text-sm text-slate-600">Top hours (last 30 days):</span>
                  {peakTop.map((p) => (
                    <span key={p.hour} className="px-2 py-1 rounded bg-slate-100 text-slate-700 font-medium">{p.label}</span>
                  ))}
                </div>
              )}
              {peakHours.length === 0 ? (
                <p className="text-slate-500 py-8 text-center">No transaction data for hourly breakdown.</p>
              ) : (
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart data={peakHours} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" stroke="#64748b" fontSize={11} />
                    <YAxis tickFormatter={(v) => `₹${v >= 1000 ? (v / 1000).toFixed(0) + "k" : v}`} stroke="#64748b" fontSize={11} />
                    <Tooltip formatter={(value: number) => formatCurrency(value)} labelFormatter={(l) => l} />
                    <Bar dataKey="sales" name="Sales" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </section>

            {/* Risk prediction for cash mismatch */}
            <section className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
              <h2 className="text-lg font-semibold text-slate-800 mb-4">Cash mismatch risk prediction</h2>
              {!cashRisk ? (
                <p className="text-slate-500 py-8 text-center">Unable to load risk data.</p>
              ) : (
                <div className={`rounded-xl border-2 p-5 ${riskColor}`}>
                  <div className="flex flex-wrap items-center gap-4 mb-3">
                    <span className="text-lg font-bold uppercase">Risk: {cashRisk.riskLevel}</span>
                    <span className="text-sm">Score: {cashRisk.score}/100</span>
                    {cashRisk.varianceDays > 0 && (
                      <span className="text-sm">{cashRisk.varianceDays} days with variance • {formatCurrency(cashRisk.totalVarianceAmount)} total</span>
                    )}
                    {cashRisk.invoiceEdits > 0 && <span className="text-sm">{cashRisk.invoiceEdits} invoice edits</span>}
                  </div>
                  <p className="text-sm opacity-90">{cashRisk.message}</p>
                </div>
              )}
            </section>

            {/* Outlet-wise growth or decline */}
            {showOutletTrends && (
              <section className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
                <h2 className="text-lg font-semibold text-slate-800 mb-4">Outlet-wise growth or decline</h2>
                {outletTrends.length === 0 ? (
                  <p className="text-slate-500 py-8 text-center">No outlet trend data.</p>
                ) : (
                  <>
                    <ResponsiveContainer width="100%" height={300}>
                      <BarChart data={outletTrends} margin={{ top: 5, right: 20, left: 0, bottom: 5 }} layout="vertical">
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis type="number" tickFormatter={(v) => `${v}%`} stroke="#64748b" />
                        <YAxis type="category" dataKey="outletName" width={120} stroke="#64748b" fontSize={12} />
                        <Tooltip formatter={(value: number) => [`${value}%`, "Change"]} content={({ active, payload }) => (active && payload?.[0] ? (
                          <div className="bg-white border border-slate-200 rounded-lg shadow-lg p-3 text-sm">
                            <p className="font-medium text-slate-800">{payload[0].payload.outletName}</p>
                            <p>Change: {payload[0].payload.changePercent}% ({payload[0].payload.trend})</p>
                            <p>Recent 30d: {formatCurrency(payload[0].payload.recentSales)}</p>
                            <p>Previous 30d: {formatCurrency(payload[0].payload.previousSales)}</p>
                          </div>
                        ) : null)} />
                        <Bar dataKey="changePercent" name="Change %" fill="#10b981" radius={[0, 4, 4, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                    <div className="flex flex-wrap gap-2 mt-4">
                      {outletTrends.map((t) => (
                        <span
                          key={t.outletId}
                          className={`px-2 py-1 rounded text-xs font-medium ${
                            t.trend === "growth" ? "bg-emerald-100 text-emerald-800" : t.trend === "decline" ? "bg-red-100 text-red-800" : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {t.outletName}: {t.changePercent > 0 ? "+" : ""}{t.changePercent}%
                        </span>
                      ))}
                    </div>
                  </>
                )}
              </section>
            )}

            {/* Chat about predictions — natural language */}
            <section className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
              <button
                type="button"
                onClick={() => setChatOpen(!chatOpen)}
                className="w-full flex items-center justify-between p-4 text-left hover:bg-slate-50 transition-colors"
              >
                <h2 className="text-lg font-semibold text-slate-800 flex items-center gap-2">
                  <span>💬</span> Chat about predictions
                </h2>
                <span className="text-slate-500 text-sm">{chatOpen ? "▼ Collapse" : "▶ Expand"}</span>
              </button>
              {chatOpen && (
                <>
                  <div className="border-t border-slate-200 bg-slate-50/50 px-4 py-2 text-sm text-slate-600">
                    Ask in natural language: future sales, inventory needs, peak hours, cash risk, outlet trends.
                  </div>
                  <div className="min-h-[280px] max-h-[400px] overflow-y-auto p-4 space-y-3 flex flex-col">
                    {chatMessages.length === 0 && (
                      <p className="text-sm text-slate-500">
                        Try: &quot;What are my predicted sales for next week?&quot; or &quot;When are peak hours?&quot; or &quot;What is my cash risk?&quot;
                      </p>
                    )}
                    {chatMessages.map((m, i) => (
                      <div
                        key={i}
                        className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                      >
                        <div
                          className={`max-w-[85%] px-4 py-2 rounded-xl text-sm ${
                            m.role === "user"
                              ? "bg-brand-600 text-white"
                              : "bg-slate-100 text-slate-800"
                          }`}
                        >
                          <p className="whitespace-pre-wrap">{m.content}</p>
                        </div>
                      </div>
                    ))}
                    {chatLoading && (
                      <div className="flex justify-start">
                        <div className="px-4 py-2 rounded-xl bg-slate-100 text-slate-500 text-sm">
                          Thinking...
                        </div>
                      </div>
                    )}
                    <div ref={chatEndRef} />
                  </div>
                  <form
                    onSubmit={(e) => { e.preventDefault(); sendChatMessage(); }}
                    className="p-4 border-t border-slate-200 flex gap-2"
                  >
                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder="Ask anything about predictions..."
                      className="flex-1 px-4 py-2.5 rounded-lg border border-slate-200 text-sm focus:ring-2 focus:ring-brand-500 focus:border-brand-500"
                      disabled={chatLoading}
                    />
                    <button
                      type="submit"
                      disabled={chatLoading || !chatInput.trim()}
                      className="px-4 py-2.5 rounded-lg bg-brand-600 text-white text-sm font-medium hover:bg-brand-500 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      Send
                    </button>
                  </form>
                </>
              )}
            </section>
          </div>
        )}
      </div>
    </Layout>
  );
}
