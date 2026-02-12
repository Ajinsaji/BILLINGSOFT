import { useState, useEffect } from "react";
import { useParams, Link } from "react-router-dom";
import Layout from "../components/Layout";
import { useAuth } from "../hooks/useAuth";
import { fetchWithAuth } from "../lib/api";

interface CustomerProfile {
  id: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  gstin?: string | null;
  address?: string | null;
  stateCode?: string | null;
  outstandingDues: number;
  invoiceCount: number;
  totalSales: number;
}

interface CustomerInvoice {
  id: string;
  invoiceNo: string;
  status: string;
  total: number;
  dueAmount: number;
  dueDate?: string | null;
  createdAt: string;
}

interface SalesData {
  totalSales: number;
  totalTax: number;
  invoiceCount: number;
  monthly: { month: string; total: number; count: number }[];
}

const formatCurrency = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(n);
const formatDate = (s: string) => new Date(s).toLocaleDateString("en-IN");

export default function CustomerDetail() {
  const { id } = useParams<{ id: string }>();
  const { getHeaders } = useAuth();
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [invoices, setInvoices] = useState<CustomerInvoice[]>([]);
  const [sales, setSales] = useState<SalesData | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editGstin, setEditGstin] = useState("");
  const [editAddress, setEditAddress] = useState("");
  const [saveLoading, setSaveLoading] = useState(false);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    Promise.all([
      fetchWithAuth(`/api/customers/${id}`, { headers: getHeaders() }).then((r) => (r.ok ? r.json() : null)),
      fetchWithAuth(`/api/customers/${id}/invoices`, { headers: getHeaders() }).then((r) => (r.ok ? r.json() : [])),
      fetchWithAuth(`/api/customers/${id}/sales`, { headers: getHeaders() }).then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([p, inv, s]) => {
        setProfile(p);
        setInvoices(Array.isArray(inv) ? inv : []);
        setSales(s);
        if (p) {
          setEditName(p.name);
          setEditPhone(p.phone ?? "");
          setEditEmail(p.email ?? "");
          setEditGstin(p.gstin ?? "");
          setEditAddress(p.address ?? "");
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [id]);

  const handleSaveProfile = async () => {
    if (!id) return;
    setSaveLoading(true);
    try {
      const res = await fetchWithAuth(`/api/customers/${id}`, {
        method: "PATCH",
        headers: getHeaders(),
        body: JSON.stringify({
          name: editName,
          phone: editPhone || undefined,
          email: editEmail || undefined,
          gstin: editGstin || undefined,
          address: editAddress || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setProfile((prev) => (prev ? { ...prev, ...data } : null));
      setEditing(false);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSaveLoading(false);
    }
  };

  const statusColors: Record<string, string> = {
    PENDING: "bg-amber-100 text-amber-800",
    PAID: "bg-emerald-100 text-emerald-800",
    PARTIAL: "bg-blue-100 text-blue-800",
    CANCELLED: "bg-slate-100 text-slate-600",
  };

  if (loading || !profile) {
    return (
      <Layout>
        <div className="p-8">
          {loading ? (
            <div className="animate-pulse space-y-4">
              <div className="h-8 w-48 bg-slate-200 rounded" />
              <div className="h-32 bg-slate-200 rounded-xl" />
            </div>
          ) : (
            <div className="text-slate-600">
              Customer not found. <Link to="/customers" className="text-brand-600 hover:underline">Back to Customers</Link>
            </div>
          )}
        </div>
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="p-8">
        <div className="mb-6 flex items-center gap-4">
          <Link to="/customers" className="text-slate-500 hover:text-slate-700">← Customers</Link>
          <h1 className="text-2xl font-bold text-slate-800">{profile.name}</h1>
        </div>

        {/* Profile card with contact & GSTIN */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6 mb-6">
          <div className="flex justify-between items-start mb-4">
            <h2 className="text-lg font-semibold text-slate-800">Profile & contact</h2>
            {!editing ? (
              <button
                onClick={() => setEditing(true)}
                className="text-sm text-brand-600 hover:underline"
              >
                Edit
              </button>
            ) : (
              <div className="flex gap-2">
                <button
                  onClick={() => setEditing(false)}
                  className="px-3 py-1 rounded border border-slate-200 text-sm"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSaveProfile}
                  disabled={saveLoading}
                  className="px-3 py-1 rounded bg-brand-600 text-white text-sm disabled:opacity-50"
                >
                  {saveLoading ? "Saving..." : "Save"}
                </button>
              </div>
            )}
          </div>
          {editing ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm text-slate-600 mb-1">Name</label>
                <input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <label className="block text-sm text-slate-600 mb-1">Phone</label>
                <input
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <label className="block text-sm text-slate-600 mb-1">Email</label>
                <input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>
              <div>
                <label className="block text-sm text-slate-600 mb-1">GSTIN</label>
                <input
                  value={editGstin}
                  onChange={(e) => setEditGstin(e.target.value)}
                  placeholder="15-digit GSTIN"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-sm text-slate-600 mb-1">Address</label>
                <input
                  value={editAddress}
                  onChange={(e) => setEditAddress(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
              <p><span className="text-slate-500">Phone</span> {profile.phone ?? "—"}</p>
              <p><span className="text-slate-500">Email</span> {profile.email ?? "—"}</p>
              <p><span className="text-slate-500">GSTIN</span> {profile.gstin ?? "—"}</p>
              <p className="md:col-span-2"><span className="text-slate-500">Address</span> {profile.address ?? "—"}</p>
            </div>
          )}
        </div>

        {/* Summary cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
          <div className="p-4 bg-white rounded-xl shadow-sm border border-slate-200">
            <p className="text-sm text-slate-500">Outstanding dues</p>
            <p className={`text-xl font-bold ${profile.outstandingDues > 0 ? "text-amber-600" : "text-slate-800"}`}>
              {formatCurrency(profile.outstandingDues)}
            </p>
          </div>
          <div className="p-4 bg-white rounded-xl shadow-sm border border-slate-200">
            <p className="text-sm text-slate-500">Total sales</p>
            <p className="text-xl font-bold text-slate-800">{formatCurrency(profile.totalSales)}</p>
          </div>
          <div className="p-4 bg-white rounded-xl shadow-sm border border-slate-200">
            <p className="text-sm text-slate-500">Invoices</p>
            <p className="text-xl font-bold text-slate-800">{profile.invoiceCount}</p>
          </div>
        </div>

        {/* Purchase history */}
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden mb-6">
          <h2 className="px-6 py-4 font-semibold text-slate-800 border-b border-slate-200">Purchase history</h2>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className="text-left px-4 py-3 font-medium text-slate-600">Invoice</th>
                  <th className="text-left px-4 py-3 font-medium text-slate-600">Date</th>
                  <th className="text-left px-4 py-3 font-medium text-slate-600">Status</th>
                  <th className="text-right px-4 py-3 font-medium text-slate-600">Total</th>
                  <th className="text-right px-4 py-3 font-medium text-slate-600">Due</th>
                </tr>
              </thead>
              <tbody>
                {invoices.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-slate-500">No invoices yet</td>
                  </tr>
                ) : (
                  invoices.map((inv) => (
                    <tr key={inv.id} className="border-b border-slate-100 hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <Link to={`/invoices/${inv.id}`} className="font-medium text-brand-600 hover:underline">
                          {inv.invoiceNo}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{formatDate(inv.createdAt)}</td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded text-xs font-medium ${statusColors[inv.status] ?? "bg-slate-100"}`}>
                          {inv.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right text-slate-800">{formatCurrency(inv.total)}</td>
                      <td className="px-4 py-3 text-right">
                        {inv.dueAmount > 0 ? (
                          <span className="text-amber-600 font-medium">{formatCurrency(inv.dueAmount)}</span>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Customer-wise sales analysis */}
        {sales && (
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden mb-6">
            <h2 className="px-6 py-4 font-semibold text-slate-800 border-b border-slate-200">Sales analysis</h2>
            <div className="p-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                <p><span className="text-slate-500">Total sales</span> <span className="font-semibold">{formatCurrency(sales.totalSales)}</span></p>
                <p><span className="text-slate-500">Total GST</span> <span className="font-semibold">{formatCurrency(sales.totalTax)}</span></p>
              </div>
              {sales.monthly.length > 0 && (
                <div>
                  <p className="text-sm text-slate-600 mb-2">Last 12 months</p>
                  <div className="space-y-2">
                    {sales.monthly.map((m) => (
                      <div key={m.month} className="flex items-center gap-3">
                        <span className="w-24 text-sm text-slate-600">{m.month}</span>
                        <div className="flex-1 h-6 bg-slate-100 rounded overflow-hidden">
                          <div
                            className="h-full bg-brand-500 rounded min-w-[2px]"
                            style={{ width: `${Math.min(100, (m.total / Math.max(...sales.monthly.map((x) => x.total), 1)) * 100)}%` }}
                          />
                        </div>
                        <span className="text-sm font-medium w-24 text-right">{formatCurrency(m.total)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* AI insights placeholder */}
        <div className="bg-slate-50 rounded-xl border border-slate-200 border-dashed p-6">
          <h2 className="text-lg font-semibold text-slate-800 mb-2">AI customer insights</h2>
          <p className="text-slate-500 text-sm">
            Behavior insights and recommendations will appear here once AI analysis is enabled.
          </p>
        </div>
      </div>
    </Layout>
  );
}
