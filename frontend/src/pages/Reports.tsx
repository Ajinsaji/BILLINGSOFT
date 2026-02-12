import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import Layout from "../components/Layout";
import { useAuth } from "../hooks/useAuth";
import { fetchWithAuth } from "../lib/api";

interface DailySale {
  date: string;
  total: number;
  count: number;
  tax: number;
}

export default function Reports() {
  const [daily, setDaily] = useState<DailySale[]>([]);
  const [grandTotal, setGrandTotal] = useState(0);
  const [totalTax, setTotalTax] = useState(0);
  const [from, setFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [loading, setLoading] = useState(true);
  const { getHeaders } = useAuth();

  useEffect(() => {
    setLoading(true);
    fetchWithAuth(`/api/reports/sales?from=${from}&to=${to}`, { headers: getHeaders() })
      .then((r) => r.json().then((data) => ({ ok: r.ok, data })))
      .then(({ ok, data }) => {
        if (ok && data) {
          setDaily(Array.isArray(data.daily) ? data.daily : []);
          setGrandTotal(Number(data.grandTotal) || 0);
          setTotalTax(Number(data.totalTax) || 0);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [from, to]);

  const formatCurrency = (n: number) =>
    new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(n);
  const formatDate = (s: string) => new Date(s).toLocaleDateString("en-IN");

  const maxTotal = Math.max(...daily.map((d) => d.total), 1);

  return (
    <Layout>
      <div className="p-8">
        <div className="flex justify-between items-center mb-6 flex-wrap gap-2">
          <h1 className="text-2xl font-bold text-slate-800">Sales Report</h1>
          <div className="flex gap-2">
            <Link
              to="/analytics"
              className="px-4 py-2 rounded-lg bg-brand-600 text-white font-medium hover:bg-brand-500"
            >
              Charts &amp; Analytics
            </Link>
            <Link
              to="/invoices"
              className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 font-medium hover:bg-slate-50"
            >
              View Invoices
            </Link>
          </div>
        </div>
        <div className="mb-6 flex flex-wrap gap-4 items-end">
          <div>
            <label className="block text-sm text-slate-600 mb-1">From</label>
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="px-4 py-2 rounded-lg border border-slate-200"
            />
          </div>
          <div>
            <label className="block text-sm text-slate-600 mb-1">To</label>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="px-4 py-2 rounded-lg border border-slate-200"
            />
          </div>
        </div>
        {loading ? (
          <div className="animate-pulse h-64 bg-slate-200 rounded-xl" />
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
              <div className="p-5 bg-white rounded-xl shadow-sm border border-slate-200">
                <p className="text-sm text-slate-500">Total Sales</p>
                <p className="text-2xl font-bold text-slate-800 mt-1">
                  {formatCurrency(grandTotal)}
                </p>
              </div>
              <div className="p-5 bg-white rounded-xl shadow-sm border border-slate-200">
                <p className="text-sm text-slate-500">Total GST</p>
                <p className="text-2xl font-bold text-slate-800 mt-1">
                  {formatCurrency(totalTax)}
                </p>
              </div>
            </div>
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
              <h2 className="px-6 py-4 font-semibold text-slate-800 border-b border-slate-200">
                Daily breakdown
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="text-left px-4 py-3 font-medium text-slate-600">Date</th>
                      <th className="text-right px-4 py-3 font-medium text-slate-600">Invoices</th>
                      <th className="text-right px-4 py-3 font-medium text-slate-600">GST</th>
                      <th className="text-right px-4 py-3 font-medium text-slate-600">Sales</th>
                      <th className="text-left px-4 py-3 font-medium text-slate-600 w-48">Chart</th>
                    </tr>
                  </thead>
                  <tbody>
                    {daily.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                          No data for selected period
                        </td>
                      </tr>
                    ) : (
                      daily.map((d) => (
                        <tr
                          key={d.date}
                          className="border-b border-slate-100 hover:bg-slate-50"
                        >
                          <td className="px-4 py-3 font-medium text-slate-800">
                            {formatDate(d.date)}
                          </td>
                          <td className="px-4 py-3 text-right text-slate-600">
                            {d.count}
                          </td>
                          <td className="px-4 py-3 text-right text-slate-600">
                            {formatCurrency(d.tax)}
                          </td>
                          <td className="px-4 py-3 text-right font-medium text-slate-800">
                            {formatCurrency(d.total)}
                          </td>
                          <td className="px-4 py-3">
                            <div
                              className="h-6 bg-brand-500 rounded min-w-[2px]"
                              style={{
                                width: `${Math.max(2, (d.total / maxTotal) * 100)}%`,
                              }}
                            />
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </Layout>
  );
}
