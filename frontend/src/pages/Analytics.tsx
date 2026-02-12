import { useState, useEffect } from "react";
import Layout from "../components/Layout";
import { useAuth } from "../hooks/useAuth";
import { fetchWithAuth } from "../lib/api";
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";

const COLORS = ["#0ea5e9", "#8b5cf6", "#10b981", "#f59e0b", "#ef4444", "#6366f1", "#ec4899", "#14b8a6"];

function formatCurrency(n: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);
}

function formatDate(s: string) {
  return new Date(s).toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
}

function formatMonth(s: string) {
  return new Date(s + "-01").toLocaleDateString("en-IN", { month: "short", year: "2-digit" });
}

export default function Analytics() {
  const { getHeaders, outlets, user } = useAuth();
  const [from, setFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [loading, setLoading] = useState(true);

  // Sales
  const [daily, setDaily] = useState<{ date: string; total: number; count: number; tax: number }[]>([]);
  const [monthly, setMonthly] = useState<{ month: string; total: number; count: number; tax: number }[]>([]);
  const [grandTotal, setGrandTotal] = useState(0);

  // Payment modes
  const [paymentModes, setPaymentModes] = useState<{ mode: string; amount: number; share: number }[]>([]);
  const [paymentTotal, setPaymentTotal] = useState(0);

  // Inventory consumption
  const [consumption, setConsumption] = useState<{ date: string; quantity: number }[]>([]);

  // Staff performance
  const [staffInvoices, setStaffInvoices] = useState<{ userId: string; name: string; count: number; total: number }[]>([]);

  // Outlet comparison
  const [outletComparison, setOutletComparison] = useState<{ outletId: string; outletName: string; total: number }[]>([]);

  const canViewStaff = user?.role === "ADMIN" || user?.role === "ACCOUNTANT";
  const showOutletComparison = outlets.length > 1;

  const query = `from=${from}&to=${to}`;

  useEffect(() => {
    setLoading(true);
    Promise.all([
      fetchWithAuth(`/api/reports/sales?${query}`, { headers: getHeaders() }).then((r) => r.json()),
      fetchWithAuth(`/api/reports/payment-modes?${query}`, { headers: getHeaders() }).then((r) => r.json()),
      fetchWithAuth(`/api/inventory/consumption?${query}`, { headers: getHeaders() }).then((r) => r.json()),
      ...(canViewStaff
        ? [fetchWithAuth(`/api/staff-reports/invoices?${query}`, { headers: getHeaders() }).then((r) => r.json())]
        : [Promise.resolve(null)]),
      ...(showOutletComparison
        ? [fetchWithAuth(`/api/reports/outlet-comparison?${query}`, { headers: getHeaders() }).then((r) => r.json())]
        : [Promise.resolve(null)]),
    ])
      .then(([salesRes, paymentRes, consumptionRes, staffRes, outletRes]) => {
        if (salesRes?.daily) {
          setDaily(Array.isArray(salesRes.daily) ? salesRes.daily : []);
          setMonthly(Array.isArray(salesRes.monthly) ? salesRes.monthly : []);
          setGrandTotal(Number(salesRes.grandTotal) || 0);
        }
        if (paymentRes?.breakdown) {
          setPaymentModes(Array.isArray(paymentRes.breakdown) ? paymentRes.breakdown : []);
          setPaymentTotal(Number(paymentRes.total) || 0);
        }
        if (consumptionRes?.daily) {
          setConsumption(Array.isArray(consumptionRes.daily) ? consumptionRes.daily : []);
        }
        if (canViewStaff && staffRes?.byStaff) {
          setStaffInvoices(
            staffRes.byStaff.map((s: { userId: string; name: string; count: number; total: number }) => ({
              userId: s.userId,
              name: s.name,
              count: s.count,
              total: s.total,
            }))
          );
        } else {
          setStaffInvoices([]);
        }
        if (showOutletComparison && outletRes?.comparison) {
          setOutletComparison(Array.isArray(outletRes.comparison) ? outletRes.comparison : []);
        } else {
          setOutletComparison([]);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [from, to, getHeaders, canViewStaff, showOutletComparison]);

  return (
    <Layout>
      <div className="p-8">
        <div className="flex flex-wrap justify-between items-center gap-4 mb-6">
          <h1 className="text-2xl font-bold text-slate-800">Analytics & Charts</h1>
          <div className="flex flex-wrap gap-3 items-end">
            <div>
              <label className="block text-sm text-slate-600 mb-1">From</label>
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
              />
            </div>
            <div>
              <label className="block text-sm text-slate-600 mb-1">To</label>
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
              />
            </div>
          </div>
        </div>

        {loading ? (
          <div className="space-y-6">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-80 bg-slate-200 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="space-y-8">
            {/* Sales trend line chart */}
            <section className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
              <h2 className="text-lg font-semibold text-slate-800 mb-4">Sales trend (daily)</h2>
              {daily.length === 0 ? (
                <p className="text-slate-500 py-8 text-center">No sales data for the selected period.</p>
              ) : (
                <ResponsiveContainer width="100%" height={320}>
                  <LineChart data={daily} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="date" tickFormatter={formatDate} stroke="#64748b" fontSize={12} />
                    <YAxis tickFormatter={(v) => `₹${v >= 1000 ? (v / 1000).toFixed(0) + "k" : v}`} stroke="#64748b" fontSize={12} />
                    <Tooltip
                      formatter={(value: number) => [formatCurrency(value), "Sales"]}
                      labelFormatter={formatDate}
                    />
                    <Legend />
                    <Line type="monotone" dataKey="total" name="Sales" stroke="#0ea5e9" strokeWidth={2} dot={{ r: 3 }} />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </section>

            {/* Daily vs Monthly comparison bar charts */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
                <h2 className="text-lg font-semibold text-slate-800 mb-4">Daily sales comparison</h2>
                {daily.length === 0 ? (
                  <p className="text-slate-500 py-8 text-center">No data.</p>
                ) : (
                  <ResponsiveContainer width="100%" height={280}>
                    <BarChart data={daily} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="date" tickFormatter={formatDate} stroke="#64748b" fontSize={11} />
                      <YAxis tickFormatter={(v) => `₹${v >= 1000 ? (v / 1000).toFixed(0) + "k" : v}`} stroke="#64748b" fontSize={11} />
                      <Tooltip formatter={(value: number) => [formatCurrency(value), "Sales"]} labelFormatter={formatDate} />
                      <Bar dataKey="total" name="Sales" fill="#8b5cf6" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </section>
              <section className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
                <h2 className="text-lg font-semibold text-slate-800 mb-4">Monthly sales comparison</h2>
                {monthly.length === 0 ? (
                  <p className="text-slate-500 py-8 text-center">No data.</p>
                ) : (
                  <ResponsiveContainer width="100%" height={280}>
                    <BarChart data={monthly} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="month" tickFormatter={formatMonth} stroke="#64748b" fontSize={11} />
                      <YAxis tickFormatter={(v) => `₹${v >= 1000 ? (v / 1000).toFixed(0) + "k" : v}`} stroke="#64748b" fontSize={11} />
                      <Tooltip formatter={(value: number) => [formatCurrency(value), "Sales"]} labelFormatter={formatMonth} />
                      <Bar dataKey="total" name="Sales" fill="#10b981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </section>
            </div>

            {/* Payment mode pie chart */}
            <section className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
              <h2 className="text-lg font-semibold text-slate-800 mb-4">Payment mode breakdown</h2>
              {paymentModes.length === 0 ? (
                <p className="text-slate-500 py-8 text-center">No payment data for the selected period.</p>
              ) : (
                <div className="flex flex-wrap items-center gap-8">
                  <ResponsiveContainer width="100%" height={280}>
                    <PieChart>
                      <Pie
                        data={paymentModes}
                        dataKey="amount"
                        nameKey="mode"
                        cx="50%"
                        cy="50%"
                        outerRadius={100}
                        label={({ mode, share }) => `${mode} ${share.toFixed(0)}%`}
                      >
                        {paymentModes.map((_, i) => (
                          <Cell key={i} fill={COLORS[i % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(value: number) => formatCurrency(value)} />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="text-sm text-slate-600">
                    <p className="font-medium text-slate-800">Total: {formatCurrency(paymentTotal)}</p>
                  </div>
                </div>
              )}
            </section>

            {/* Inventory consumption */}
            <section className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
              <h2 className="text-lg font-semibold text-slate-800 mb-4">Inventory consumption (units sold per day)</h2>
              {consumption.length === 0 ? (
                <p className="text-slate-500 py-8 text-center">No consumption data for the selected period.</p>
              ) : (
                <ResponsiveContainer width="100%" height={300}>
                  <BarChart data={consumption} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="date" tickFormatter={formatDate} stroke="#64748b" fontSize={12} />
                    <YAxis stroke="#64748b" fontSize={12} />
                    <Tooltip labelFormatter={formatDate} />
                    <Bar dataKey="quantity" name="Units sold" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </section>

            {/* Staff performance (Admin/Accountant only) */}
            {canViewStaff && (
              <section className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
                <h2 className="text-lg font-semibold text-slate-800 mb-4">Staff performance (invoices & sales)</h2>
                {staffInvoices.length === 0 ? (
                  <p className="text-slate-500 py-8 text-center">No staff data for the selected period.</p>
                ) : (
                  <ResponsiveContainer width="100%" height={300}>
                    <BarChart
                      data={staffInvoices}
                      layout="vertical"
                      margin={{ top: 5, right: 30, left: 80, bottom: 5 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis type="number" tickFormatter={(v) => `₹${v >= 1000 ? (v / 1000).toFixed(0) + "k" : v}`} stroke="#64748b" />
                      <YAxis type="category" dataKey="name" width={70} stroke="#64748b" fontSize={12} />
                      <Tooltip formatter={(value: number) => [formatCurrency(value), "Sales"]} content={({ active, payload }) => (active && payload?.[0] ? (
                        <div className="bg-white border border-slate-200 rounded-lg shadow-lg p-3 text-sm">
                          <p className="font-medium text-slate-800">{payload[0].payload.name}</p>
                          <p>Sales: {formatCurrency(payload[0].payload.total)}</p>
                          <p>Invoices: {payload[0].payload.count}</p>
                        </div>
                      ) : null)} />
                      <Bar dataKey="total" name="Sales" fill="#6366f1" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </section>
            )}

            {/* Outlet-wise comparison */}
            {showOutletComparison && (
              <section className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
                <h2 className="text-lg font-semibold text-slate-800 mb-4">Outlet-wise comparison</h2>
                {outletComparison.length === 0 ? (
                  <p className="text-slate-500 py-8 text-center">No outlet data for the selected period.</p>
                ) : (
                  <ResponsiveContainer width="100%" height={300}>
                    <BarChart data={outletComparison} margin={{ top: 5, right: 20, left: 0, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="outletName" stroke="#64748b" fontSize={12} />
                      <YAxis tickFormatter={(v) => `₹${v >= 1000 ? (v / 1000).toFixed(0) + "k" : v}`} stroke="#64748b" fontSize={12} />
                      <Tooltip formatter={(value: number) => [formatCurrency(value), "Sales"]} />
                      <Bar dataKey="total" name="Sales" fill="#ec4899" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </Layout>
  );
}
