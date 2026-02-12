import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import Layout from "../components/Layout";
import { useAuth } from "../hooks/useAuth";
import { fetchWithAuth } from "../lib/api";

interface Summary {
  todaySales: number;
  pendingInvoices: number;
  paidInvoices: number;
  productCount: number;
  customerCount: number;
  overdueInvoices?: number;
}

interface CompanyOutlet {
  outletId: string;
  outletName: string;
  todaySales: number;
  pendingInvoices: number;
  paidInvoices: number;
}

interface CompanySummary {
  companyName: string;
  todaySales: number;
  pendingInvoices: number;
  paidInvoices: number;
  overdueInvoices: number;
  productCount: number;
  customerCount: number;
  outlets: CompanyOutlet[];
}

interface GuardStatus {
  faultCount: number;
  highSeverityCount: number;
  lastCheck: string;
}

export default function Dashboard() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [companySummary, setCompanySummary] = useState<CompanySummary | null>(null);
  const [view, setView] = useState<"outlet" | "company">("outlet");
  const [guardStatus, setGuardStatus] = useState<GuardStatus | null>(null);
  const { getHeaders, outlets, user } = useAuth();

  const canViewGuard = user?.role === "ADMIN" || user?.role === "ACCOUNTANT";

  useEffect(() => {
    fetchWithAuth("/api/dashboard/summary", { headers: getHeaders() })
      .then((r) => r.json().then((data) => ({ ok: r.ok, data })))
      .then(({ ok, data }) => {
        if (ok) setSummary(data);
        else setSummary(null);
      })
      .catch(() => setSummary(null));
  }, [getHeaders]);

  useEffect(() => {
    if (outlets.length <= 1) return;
    fetchWithAuth("/api/dashboard/company-summary", { headers: getHeaders() })
      .then((r) => r.json().then((data) => ({ ok: r.ok, data })))
      .then(({ ok, data }) => {
        if (ok) setCompanySummary(data);
        else setCompanySummary(null);
      })
      .catch(() => setCompanySummary(null));
  }, [outlets.length, getHeaders]);

  useEffect(() => {
    if (!canViewGuard) return;
    const poll = () => {
      fetchWithAuth("/api/guard/status", { headers: getHeaders() })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => data && setGuardStatus({ faultCount: data.faultCount, highSeverityCount: data.highSeverityCount, lastCheck: data.lastCheck }))
        .catch(() => setGuardStatus(null));
    };
    poll();
    const id = setInterval(poll, 60 * 1000);
    return () => clearInterval(id);
  }, [canViewGuard, getHeaders]);

  const showCompanyView = outlets.length > 1 && companySummary;

  const formatCurrency = (n: number) =>
    new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(Number(n) || 0);

  const cards = summary
    ? [
        { label: "Today's Sales", value: formatCurrency(summary.todaySales ?? 0), color: "bg-brand-500", link: "/invoices" },
        { label: "Pending Invoices", value: summary.pendingInvoices, color: "bg-amber-500", link: "/invoices?status=PENDING" },
        { label: "Overdue", value: summary.overdueInvoices ?? 0, color: "bg-red-500", link: "/invoices?overdue=true" },
        { label: "Paid Invoices", value: summary.paidInvoices, color: "bg-emerald-600", link: "/invoices" },
        { label: "Products", value: summary.productCount, color: "bg-blue-500", link: "/products" },
        { label: "Customers", value: summary.customerCount, color: "bg-violet-500", link: "/customers" },
      ]
    : [];

  return (
    <Layout>
      <div className="p-8">
        {guardStatus && guardStatus.faultCount > 0 && (
          <Link
            to="/faults"
            className="block mb-4 p-4 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100 transition-colors"
          >
            <div className="flex items-center gap-2">
              <span className="text-xl">🛡️</span>
              <div>
                <p className="font-medium">Live Guard: {guardStatus.faultCount} fault(s) detected</p>
                <p className="text-sm text-amber-700">
                  {guardStatus.highSeverityCount > 0 ? `${guardStatus.highSeverityCount} high severity — ` : ""}
                  Click to view details
                </p>
              </div>
              <span className="ml-auto text-amber-600">→</span>
            </div>
          </Link>
        )}
        <div className="flex justify-between items-center mb-6 flex-wrap gap-2">
          <h1 className="text-2xl font-bold text-slate-800">Dashboard</h1>
          {showCompanyView && (
            <div className="flex gap-2">
              <button
                onClick={() => setView("outlet")}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium ${view === "outlet" ? "bg-brand-600 text-white" : "bg-slate-200 text-slate-700"}`}
              >
                Current outlet
              </button>
              <button
                onClick={() => setView("company")}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium ${view === "company" ? "bg-brand-600 text-white" : "bg-slate-200 text-slate-700"}`}
              >
                Company-wide
              </button>
            </div>
          )}
        </div>
        {view === "company" && companySummary ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
              <div className="p-5 bg-white rounded-xl shadow-sm border border-slate-200">
                <p className="text-sm text-slate-500 mb-1">Today&apos;s Sales</p>
                <p className="text-2xl font-bold text-slate-800">{formatCurrency(companySummary.todaySales)}</p>
              </div>
              <div className="p-5 bg-white rounded-xl shadow-sm border border-slate-200">
                <p className="text-sm text-slate-500 mb-1">Pending Invoices</p>
                <p className="text-2xl font-bold text-slate-800">{companySummary.pendingInvoices}</p>
              </div>
              <div className="p-5 bg-white rounded-xl shadow-sm border border-slate-200">
                <p className="text-sm text-slate-500 mb-1">Paid Invoices</p>
                <p className="text-2xl font-bold text-slate-800">{companySummary.paidInvoices}</p>
              </div>
              <div className="p-5 bg-white rounded-xl shadow-sm border border-slate-200">
                <p className="text-sm text-slate-500 mb-1">Products</p>
                <p className="text-2xl font-bold text-slate-800">{companySummary.productCount}</p>
              </div>
              <div className="p-5 bg-white rounded-xl shadow-sm border border-slate-200">
                <p className="text-sm text-slate-500 mb-1">Customers</p>
                <p className="text-2xl font-bold text-slate-800">{companySummary.customerCount}</p>
              </div>
            </div>
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
              <h2 className="text-lg font-semibold text-slate-800 mb-4">By outlet</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {companySummary.outlets.map((o) => (
                  <div key={o.outletId} className="p-4 rounded-lg border border-slate-200">
                    <p className="font-semibold text-slate-800 mb-2">{o.outletName}</p>
                    <p className="text-sm text-slate-500">Today&apos;s sales: {formatCurrency(o.todaySales)}</p>
                    <p className="text-sm text-slate-500">Pending: {o.pendingInvoices} | Paid: {o.paidInvoices}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : !summary ? (
          <div className="animate-pulse space-y-4">
            <div className="h-24 bg-slate-200 rounded-xl" />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-32 bg-slate-200 rounded-xl" />
              ))}
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4 mb-8">
              {cards.map((card) => (
                <Link
                  key={card.label}
                  to={card.link}
                  className="block p-5 bg-white rounded-xl shadow-sm border border-slate-200 hover:shadow-md hover:border-slate-300 transition-all"
                >
                  <p className="text-sm text-slate-500 mb-1">{card.label}</p>
                  <p className="text-2xl font-bold text-slate-800">{card.value}</p>
                  <div className={`mt-3 h-1 w-12 rounded ${card.color}`} />
                </Link>
              ))}
            </div>
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-6">
              <h2 className="text-lg font-semibold text-slate-800 mb-4">Quick actions</h2>
              <div className="flex flex-wrap gap-3">
                <Link
                  to="/billing"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-brand-600 text-white font-medium hover:bg-brand-500 transition-colors"
                >
                  🧾 New Bill
                </Link>
                <Link
                  to="/products?add=1"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-slate-200 text-slate-700 font-medium hover:bg-slate-300 transition-colors"
                >
                  📦 Add Product
                </Link>
                <Link
                  to="/customers?add=1"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-slate-200 text-slate-700 font-medium hover:bg-slate-300 transition-colors"
                >
                  👥 Add Customer
                </Link>
                <Link
                  to="/invoices"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-slate-200 text-slate-700 font-medium hover:bg-slate-300 transition-colors"
                >
                  📄 View Invoices
                </Link>
              </div>
            </div>
          </>
        )}
      </div>
    </Layout>
  );
}
