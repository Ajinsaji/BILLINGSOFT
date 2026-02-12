import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import Layout from "../components/Layout";
import { useAuth } from "../hooks/useAuth";
import { fetchWithAuth } from "../lib/api";

interface Payment {
  id: string;
  amount: string;
  mode: string;
  createdAt: string;
  invoice?: { id: string; invoiceNo: string };
  receivedBy?: { name: string };
}

export default function Payments() {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const { getHeaders } = useAuth();

  useEffect(() => {
    fetchWithAuth(`/api/payments?page=${page}&limit=20`, { headers: getHeaders() })
      .then((r) => r.json().then((data) => ({ ok: r.ok, data })))
      .then(({ ok, data }) => {
        if (ok && data) {
          setPayments(Array.isArray(data.payments) ? data.payments : []);
          setTotal(Number(data.total) || 0);
        }
      })
      .catch(() => {});
  }, [page]);

  const formatCurrency = (n: string) =>
    new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(parseFloat(n));
  const formatDate = (s: string) => new Date(s).toLocaleString("en-IN");

  return (
    <Layout>
      <div className="p-8">
        <div className="flex justify-between items-center mb-6">
          <h1 className="text-2xl font-bold text-slate-800">Payments</h1>
          <Link
            to="/invoices"
            className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 font-medium hover:bg-slate-50"
          >
            View Invoices
          </Link>
        </div>
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
          <table className="w-full">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                <th className="text-left px-4 py-3 font-medium text-slate-600">Date</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600">Invoice</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600">Mode</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600">Received By</th>
                <th className="text-right px-4 py-3 font-medium text-slate-600">Amount</th>
              </tr>
            </thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p.id} className="border-b border-slate-100 hover:bg-slate-50">
                  <td className="px-4 py-3 text-slate-600">{formatDate(p.createdAt)}</td>
                  <td className="px-4 py-3">
                    {p.invoice ? (
                      <Link
                        to={`/invoices/${p.invoice.id}`}
                        className="text-brand-600 hover:underline"
                      >
                        {p.invoice.invoiceNo}
                      </Link>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{p.mode}</td>
                  <td className="px-4 py-3 text-slate-600">{p.receivedBy?.name ?? "—"}</td>
                  <td className="px-4 py-3 text-right font-medium text-slate-800">{formatCurrency(p.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {total > 20 && (
            <div className="px-4 py-3 flex justify-between items-center border-t border-slate-200">
              <span className="text-sm text-slate-500">Total {total} payments</span>
              <div className="flex gap-2">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="px-3 py-1 rounded border border-slate-200 text-sm disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  onClick={() => setPage((p) => p + 1)}
                  disabled={page * 20 >= total}
                  className="px-3 py-1 rounded border border-slate-200 text-sm disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
