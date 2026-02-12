import { useState, useEffect } from "react";
import { useSearchParams, Link } from "react-router-dom";
import Layout from "../components/Layout";
import { useAuth } from "../hooks/useAuth";
import { fetchWithAuth } from "../lib/api";

interface Invoice {
  id: string;
  invoiceNo: string;
  status: string;
  total: string;
  dueDate?: string | null;
  createdAt: string;
  customer?: { name: string } | null;
  createdBy?: { name: string } | null;
}

export default function Invoices() {
  const [searchParams] = useSearchParams();
  const statusFilter = searchParams.get("status") || "";
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const { getHeaders } = useAuth();

  useEffect(() => {
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (searchParams.get("overdue") === "true") params.set("overdue", "true");
    params.set("page", String(page));
    params.set("limit", "20");
    fetchWithAuth(`/api/invoices?${params}`, { headers: getHeaders() })
      .then((r) => r.json().then((data) => ({ ok: r.ok, data })))
      .then(({ ok, data }) => {
        if (ok && data) {
          setInvoices(Array.isArray(data.invoices) ? data.invoices : []);
          setTotal(Number(data.total) || 0);
        }
      })
      .catch(() => {});
  }, [statusFilter, searchParams, page]);

  const formatDate = (s: string) => new Date(s).toLocaleDateString("en-IN");
  const formatCurrency = (n: string) =>
    new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(parseFloat(n));

  const statusColors: Record<string, string> = {
    PENDING: "bg-amber-100 text-amber-800",
    PAID: "bg-emerald-100 text-emerald-800",
    PARTIAL: "bg-blue-100 text-blue-800",
    CANCELLED: "bg-slate-100 text-slate-600",
  };

  return (
    <Layout>
      <div className="p-8">
        <div className="flex justify-between items-center mb-6">
          <h1 className="text-2xl font-bold text-slate-800">Invoices</h1>
          <Link
            to="/billing"
            className="px-4 py-2 rounded-lg bg-brand-600 text-white font-medium hover:bg-brand-500"
          >
            + New Bill
          </Link>
        </div>
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-3 font-medium text-slate-600">Invoice #</th>
                  <th className="text-left px-4 py-3 font-medium text-slate-600">Customer</th>
                  <th className="text-left px-4 py-3 font-medium text-slate-600">Created by</th>
                  <th className="text-left px-4 py-3 font-medium text-slate-600">Date</th>
                  <th className="text-left px-4 py-3 font-medium text-slate-600">Status</th>
                  <th className="text-right px-4 py-3 font-medium text-slate-600">Amount</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.id} className="border-b border-slate-100 hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <Link to={`/invoices/${inv.id}`} className="font-medium text-brand-600 hover:underline">
                        {inv.invoiceNo}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{inv.customer?.name ?? "—"}</td>
                    <td className="px-4 py-3 text-slate-600">{inv.createdBy?.name ?? "—"}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {formatDate(inv.createdAt)}
                      {inv.dueDate && new Date(inv.dueDate) < new Date() && inv.status !== "PAID" && (
                        <span className="ml-2 px-1.5 py-0.5 rounded text-xs bg-red-100 text-red-700">Overdue</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-1 rounded text-xs font-medium ${statusColors[inv.status] ?? "bg-slate-100"}`}>
                        {inv.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-slate-800">{formatCurrency(inv.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {total > 20 && (
            <div className="px-4 py-3 flex justify-between items-center border-t border-slate-200">
              <span className="text-sm text-slate-500">Total {total} invoices</span>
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
