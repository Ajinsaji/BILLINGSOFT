import { useState, useEffect } from "react";
import { useParams, Link } from "react-router-dom";
import Layout from "../components/Layout";
import { useAuth } from "../hooks/useAuth";
import { fetchWithAuth } from "../lib/api";

interface InvoiceDetailData {
  id: string;
  invoiceNo: string;
  status: string;
  subtotal: string;
  discount: string;
  surcharge?: string;
  taxAmount: string;
  cgstAmount?: string;
  sgstAmount?: string;
  igstAmount?: string;
  total: string;
  dueDate?: string | null;
  createdAt: string;
  customer?: { name: string; phone?: string; email?: string } | null;
  items: { product: { name: string }; quantity: number; unitPrice: string; total: string }[];
  payments: { id: string; amount: string; mode: string; createdAt: string }[];
}

export default function InvoiceDetail() {
  const { id } = useParams();
  const [invoice, setInvoice] = useState<InvoiceDetailData | null>(null);
  const [amount, setAmount] = useState("");
  const [mode, setMode] = useState("CASH");
  const [loading, setLoading] = useState(false);
  const [sendLoading, setSendLoading] = useState<"email" | "sms" | null>(null);
  const { getHeaders } = useAuth();

  useEffect(() => {
    if (!id) return;
    fetchWithAuth(`/api/invoices/${id}`, { headers: getHeaders() })
      .then((r) => r.json())
      .then(setInvoice)
      .catch(() => setInvoice(null));
  }, [id]);

  const addPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoice || !amount || parseFloat(amount) <= 0) return;
    setLoading(true);
    try {
      const res = await fetchWithAuth("/api/payments", {
        method: "POST",
        headers: getHeaders(),
        body: JSON.stringify({ invoiceId: invoice.id, amount: parseFloat(amount), mode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      const refreshed = await fetchWithAuth(`/api/invoices/${invoice.id}`, { headers: getHeaders() }).then(
        (r) => r.json()
      );
      setInvoice(refreshed);
      setAmount("");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed";
      alert(msg.startsWith("Insufficient stock") ? `🛡️ Guard: ${msg}` : msg);
    } finally {
      setLoading(false);
    }
  };

  const formatCurrency = (n: string | number) =>
    new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
      typeof n === "string" ? parseFloat(n) : n
    );
  const formatDate = (s: string) => new Date(s).toLocaleString("en-IN");
  const formatDateShort = (s: string) => new Date(s).toLocaleDateString("en-IN");

  const handlePrint = () => window.print();

  const sendInvoiceEmail = async () => {
    if (!invoice?.id) return;
    setSendLoading("email");
    try {
      const res = await fetchWithAuth("/api/notifications/send-invoice-email", {
        method: "POST",
        headers: { ...getHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ invoiceId: invoice.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send email");
      alert("Invoice sent by email to " + (data.to || "customer"));
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to send email");
    } finally {
      setSendLoading(null);
    }
  };

  const sendInvoiceSms = async () => {
    if (!invoice?.id) return;
    setSendLoading("sms");
    try {
      const res = await fetchWithAuth("/api/notifications/send-invoice-sms", {
        method: "POST",
        headers: { ...getHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ invoiceId: invoice.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to send SMS");
      alert("Invoice sent by SMS to " + (data.to || "customer"));
    } catch (e) {
      alert(e instanceof Error ? e.message : "Failed to send SMS");
    } finally {
      setSendLoading(null);
    }
  };

  if (!invoice) {
    return (
      <Layout>
        <div className="p-8">
          <p className="text-slate-500">Loading...</p>
          <Link to="/invoices" className="text-brand-600 hover:underline mt-2 inline-block">
            ← Back to Invoices
          </Link>
        </div>
      </Layout>
    );
  }

  const paidTotal = invoice.payments.reduce((s, p) => s + parseFloat(p.amount), 0);
  const remaining = parseFloat(invoice.total) - paidTotal;
  const dueDate = invoice.dueDate ? new Date(invoice.dueDate) : null;
  const isOverdue = dueDate && dueDate < new Date() && invoice.status !== "PAID";

  return (
    <Layout>
      <div className="p-8 max-w-4xl">
        <div className="flex justify-between items-center mb-4">
          <Link to="/invoices" className="text-brand-600 hover:underline">
            ← Back to Invoices
          </Link>
          <div className="flex gap-2 flex-wrap print:hidden">
            <button
              onClick={handlePrint}
              className="px-4 py-2 rounded-lg bg-brand-600 text-white hover:bg-brand-500"
            >
              Print / Save as PDF
            </button>
            {invoice.customer?.email && (
              <button
                onClick={sendInvoiceEmail}
                disabled={!!sendLoading}
                className="px-4 py-2 rounded-lg bg-slate-600 text-white hover:bg-slate-500 disabled:opacity-50"
              >
                {sendLoading === "email" ? "Sending…" : "Send by email"}
              </button>
            )}
            {invoice.customer?.phone && (
              <button
                onClick={sendInvoiceSms}
                disabled={!!sendLoading}
                className="px-4 py-2 rounded-lg bg-slate-600 text-white hover:bg-slate-500 disabled:opacity-50"
              >
                {sendLoading === "sms" ? "Sending…" : "Send by SMS"}
              </button>
            )}
          </div>
        </div>
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
          <div className="p-6 border-b border-slate-200">
            <div className="flex justify-between items-start">
              <div>
                <h1 className="text-2xl font-bold text-slate-800">TAX INVOICE - {invoice.invoiceNo}</h1>
                <div className="flex gap-2 mt-1 flex-wrap">
                  <span
                    className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${
                      invoice.status === "PAID"
                        ? "bg-emerald-100 text-emerald-800"
                        : invoice.status === "PARTIAL"
                          ? "bg-blue-100 text-blue-800"
                          : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {invoice.status}
                  </span>
                  {isOverdue && (
                    <span className="inline-block px-2 py-0.5 rounded text-xs font-medium bg-red-100 text-red-800">
                      Overdue
                    </span>
                  )}
                </div>
              </div>
              <p className="text-slate-500 text-sm">{formatDate(invoice.createdAt)}</p>
            </div>
            {invoice.customer && (
              <p className="mt-2 text-slate-600">
                {invoice.customer.name}
                {invoice.customer.phone && ` • ${invoice.customer.phone}`}
              </p>
            )}
            {dueDate && (
              <p className="mt-1 text-sm text-slate-600">
                Due: {formatDateShort(invoice.dueDate!)}
                {isOverdue && <span className="text-red-600 ml-2">(Overdue)</span>}
              </p>
            )}
          </div>
          <div className="p-6">
            <table className="w-full">
              <thead>
                <tr className="border-b border-slate-200">
                  <th className="text-left py-2 font-medium text-slate-600">Item</th>
                  <th className="text-right py-2 font-medium text-slate-600">Qty</th>
                  <th className="text-right py-2 font-medium text-slate-600">Price</th>
                  <th className="text-right py-2 font-medium text-slate-600">Total</th>
                </tr>
              </thead>
              <tbody>
                {invoice.items.map((item, i) => (
                  <tr key={i} className="border-b border-slate-100">
                    <td className="py-2">{item.product.name}</td>
                    <td className="py-2 text-right">{item.quantity}</td>
                    <td className="py-2 text-right">{formatCurrency(item.unitPrice)}</td>
                    <td className="py-2 text-right font-medium">{formatCurrency(item.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-4 flex justify-end">
              <div className="text-right space-y-1">
                <p className="text-sm">
                  Subtotal: <span className="font-medium">{formatCurrency(invoice.subtotal)}</span>
                </p>
                {(invoice.cgstAmount && parseFloat(invoice.cgstAmount) > 0) && (
                  <p className="text-sm">
                    CGST: <span className="font-medium">{formatCurrency(invoice.cgstAmount)}</span>
                  </p>
                )}
                {(invoice.sgstAmount && parseFloat(invoice.sgstAmount) > 0) && (
                  <p className="text-sm">
                    SGST: <span className="font-medium">{formatCurrency(invoice.sgstAmount)}</span>
                  </p>
                )}
                {(invoice.igstAmount && parseFloat(invoice.igstAmount) > 0) && (
                  <p className="text-sm">
                    IGST: <span className="font-medium">{formatCurrency(invoice.igstAmount)}</span>
                  </p>
                )}
                {(!invoice.cgstAmount && !invoice.sgstAmount && !invoice.igstAmount) && (
                  <p className="text-sm">
                    Tax: <span className="font-medium">{formatCurrency(invoice.taxAmount)}</span>
                  </p>
                )}
                {parseFloat(invoice.discount) > 0 && (
                  <p className="text-sm">
                    Discount: <span className="font-medium">-{formatCurrency(invoice.discount)}</span>
                  </p>
                )}
                {invoice.surcharge && parseFloat(invoice.surcharge) > 0 && (
                  <p className="text-sm">
                    Surcharge: <span className="font-medium">+{formatCurrency(invoice.surcharge)}</span>
                  </p>
                )}
                <p className="text-lg font-bold">Total: {formatCurrency(invoice.total)}</p>
              </div>
            </div>
          </div>
          <div className="p-6 bg-slate-50 border-t border-slate-200">
            <h3 className="font-semibold text-slate-800 mb-3">Payments</h3>
            {invoice.payments.length > 0 ? (
              <ul className="space-y-2 mb-4">
                {invoice.payments.map((p) => (
                  <li key={p.id} className="flex justify-between text-sm">
                    <span>
                      {formatCurrency(p.amount)} ({p.mode}) - {formatDate(p.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-slate-500 text-sm mb-4">No payments recorded yet.</p>
            )}
            <p className="text-sm font-medium text-slate-700 mb-2">
              Paid: {formatCurrency(paidTotal)} | Remaining: {formatCurrency(remaining)}
            </p>
            {remaining > 0 && (
              <form onSubmit={addPayment} className="flex gap-3 flex-wrap print:hidden">
                <input
                  type="number"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="Amount"
                  className="px-3 py-2 rounded-lg border border-slate-200 w-32"
                />
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-slate-200"
                >
                  <option value="CASH">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="CARD">Card</option>
                  <option value="BANK">Bank</option>
                </select>
                <button
                  type="submit"
                  disabled={loading || !amount || parseFloat(amount) <= 0}
                  className="px-4 py-2 rounded-lg bg-brand-600 text-white font-medium hover:bg-brand-500 disabled:opacity-50"
                >
                  {loading ? "Adding..." : "Add Payment"}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </Layout>
  );
}