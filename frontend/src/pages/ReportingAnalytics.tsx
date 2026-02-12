import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import Layout from "../components/Layout";
import { useAuth } from "../hooks/useAuth";
import { fetchWithAuth } from "../lib/api";
import { exportToExcel, exportToPdf } from "../lib/exportReports";

function formatCurrency(n: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);
}

type ReportType = "daily-sales" | "revenue" | "gst" | "inventory" | "staff" | "outlet";

const REPORT_TYPES: { id: ReportType; label: string; needsStaffRole?: boolean }[] = [
  { id: "daily-sales", label: "Daily sales" },
  { id: "revenue", label: "Monthly & yearly revenue" },
  { id: "gst", label: "GST & tax" },
  { id: "inventory", label: "Inventory performance" },
  { id: "staff", label: "Staff performance", needsStaffRole: true },
  { id: "outlet", label: "Outlet comparison" },
];

export default function ReportingAnalytics() {
  const { getHeaders, user, outlets } = useAuth();
  const [reportType, setReportType] = useState<ReportType>("daily-sales");
  const [from, setFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<unknown>(null);

  const canViewStaff = user?.role === "ADMIN" || user?.role === "ACCOUNTANT";
  const showOutlet = outlets.length > 1;
  const q = `from=${from}&to=${to}`;

  useEffect(() => {
    setLoading(true);
    const endpoints: Record<ReportType, string> = {
      "daily-sales": `/api/reports/sales?${q}`,
      revenue: `/api/reports/revenue?${q}`,
      gst: `/api/reports/gst?${q}`,
      inventory: `/api/inventory/movement-analysis?${q}`,
      staff: `/api/staff-reports/invoices?${q}`,
      outlet: `/api/reports/outlet-comparison?${q}`,
    };
    const url = endpoints[reportType];
    if (!url || (reportType === "staff" && !canViewStaff) || (reportType === "outlet" && !showOutlet)) {
      setData(null);
      setLoading(false);
      return;
    }
    fetchWithAuth(url, { headers: getHeaders() })
      .then((r) => r.json())
      .then(setData)
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [reportType, from, to, getHeaders, canViewStaff, showOutlet]);

  const handleExportExcel = () => {
    const filename = `report-${reportType}-${from}-${to}`;
    if (reportType === "daily-sales" && data && typeof data === "object" && "daily" in data) {
      const daily = (data as { daily: { date: string; total: number; count: number; tax: number }[] }).daily;
      exportToExcel(daily.map((r) => ({ Date: r.date, Sales: r.total, Invoices: r.count, GST: r.tax })), filename, "Daily Sales");
    } else if (reportType === "revenue" && data && typeof data === "object") {
      const d = data as { daily?: { date: string; total: number }[]; monthly?: { month: string; total: number }[]; yearly?: { year: string; total: number }[] };
      const sheet = [...(d.daily ?? []).map((r) => ({ Period: r.date, Type: "Daily", Revenue: r.total })), ...(d.monthly ?? []).map((r) => ({ Period: r.month, Type: "Monthly", Revenue: r.total })), ...(d.yearly ?? []).map((r) => ({ Period: r.year, Type: "Yearly", Revenue: r.total }))];
      exportToExcel(sheet, filename, "Revenue");
    } else if (reportType === "gst" && data && typeof data === "object" && "daily" in data) {
      const daily = (data as { daily: { date: string; revenue: number; tax: number; cgst: number; sgst: number; igst: number }[] }).daily;
      exportToExcel(daily.map((r) => ({ Date: r.date, Revenue: r.revenue, GST: r.tax, CGST: r.cgst, SGST: r.sgst, IGST: r.igst })), filename, "GST");
    } else if (reportType === "inventory" && data && typeof data === "object") {
      const d = data as { fastMoving?: { name: string; qtySold: number }[]; slowMoving?: { name: string; qtySold: number }[] };
      const rows = [...(d.fastMoving ?? []).map((r) => ({ Product: r.name, "Qty sold": r.qtySold, Type: "Fast moving" })), ...(d.slowMoving ?? []).map((r) => ({ Product: r.name, "Qty sold": r.qtySold, Type: "Slow moving" }))];
      exportToExcel(rows, filename, "Inventory");
    } else if (reportType === "staff" && data && typeof data === "object" && "byStaff" in data) {
      const byStaff = (data as { byStaff: { name: string; count: number; total: number }[] }).byStaff;
      exportToExcel(byStaff.map((r) => ({ Staff: r.name, Invoices: r.count, "Sales (₹)": r.total })), filename, "Staff");
    } else if (reportType === "outlet" && data && typeof data === "object" && "comparison" in data) {
      const comparison = (data as { comparison: { outletName: string; total: number }[] }).comparison;
      exportToExcel(comparison.map((r) => ({ Outlet: r.outletName, "Sales (₹)": r.total })), filename, "Outlets");
    }
  };

  const handleExportPdf = () => {
    const title = `Report: ${REPORT_TYPES.find((r) => r.id === reportType)?.label ?? reportType} (${from} to ${to})`;
    const filename = `report-${reportType}-${from}-${to}`;
    if (reportType === "daily-sales" && data && typeof data === "object" && "daily" in data) {
      const daily = (data as { daily: { date: string; total: number; count: number; tax: number }[] }).daily;
      exportToPdf(title, ["Date", "Sales", "Invoices", "GST"], daily.map((r) => [r.date, formatCurrency(r.total), String(r.count), formatCurrency(r.tax)]), filename);
    } else if (reportType === "revenue" && data && typeof data === "object" && "yearly" in data) {
      const yearly = (data as { yearly: { year: string; total: number }[] }).yearly;
      exportToPdf(title, ["Year", "Revenue"], yearly.map((r) => [r.year, formatCurrency(r.total)]), filename);
    } else if (reportType === "gst" && data && typeof data === "object" && "daily" in data) {
      const daily = (data as { daily: { date: string; revenue: number; tax: number; cgst: number; sgst: number; igst: number }[] }).daily;
      exportToPdf(title, ["Date", "Revenue", "GST", "CGST", "SGST", "IGST"], daily.map((r) => [r.date, formatCurrency(r.revenue), formatCurrency(r.tax), formatCurrency(r.cgst), formatCurrency(r.sgst), formatCurrency(r.igst)]), filename);
    } else if (reportType === "inventory" && data && typeof data === "object") {
      const d = data as { fastMoving?: { name: string; qtySold: number }[]; slowMoving?: { name: string; qtySold: number }[] };
      const rows = [...(d.fastMoving ?? []).map((r) => [r.name, String(r.qtySold), "Fast"]), ...(d.slowMoving ?? []).map((r) => [r.name, String(r.qtySold), "Slow"])];
      exportToPdf(title, ["Product", "Qty sold", "Type"], rows, filename);
    } else if (reportType === "staff" && data && typeof data === "object" && "byStaff" in data) {
      const byStaff = (data as { byStaff: { name: string; count: number; total: number }[] }).byStaff;
      exportToPdf(title, ["Staff", "Invoices", "Sales"], byStaff.map((r) => [r.name, String(r.count), formatCurrency(r.total)]), filename);
    } else if (reportType === "outlet" && data && typeof data === "object" && "comparison" in data) {
      const comparison = (data as { comparison: { outletName: string; total: number }[] }).comparison;
      exportToPdf(title, ["Outlet", "Sales"], comparison.map((r) => [r.outletName, formatCurrency(r.total)]), filename);
    }
  };

  return (
    <Layout>
      <div className="p-8">
        <div className="flex justify-between items-center mb-6 flex-wrap gap-2">
          <div>
            <h1 className="text-2xl font-bold text-slate-800 mb-2">Reporting &amp; Analytics</h1>
            <p className="text-slate-600">Daily sales, revenue, GST, inventory, staff, and outlet reports. Export as PDF or Excel.</p>
          </div>
          <Link to="/analytics" className="px-4 py-2 rounded-lg bg-slate-200 text-slate-700 font-medium hover:bg-slate-300">Charts &amp; Analytics</Link>
        </div>

        <div className="flex flex-wrap gap-4 items-end mb-6">
          <div>
            <label className="block text-xs text-slate-500 mb-1">Report type</label>
            <select value={reportType} onChange={(e) => setReportType(e.target.value as ReportType)} className="px-3 py-2 rounded-lg border border-slate-200 text-sm min-w-[200px]">
              {REPORT_TYPES.filter((r) => (r.needsStaffRole ? canViewStaff : true) && (r.id === "outlet" ? showOutlet : true)).map((r) => (
                <option key={r.id} value={r.id}>{r.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">From</label>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-200 text-sm" />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">To</label>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="px-3 py-2 rounded-lg border border-slate-200 text-sm" />
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={handleExportExcel} disabled={!data || loading} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-500 disabled:opacity-50">Export Excel</button>
            <button type="button" onClick={handleExportPdf} disabled={!data || loading} className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-500 disabled:opacity-50">Export PDF</button>
          </div>
        </div>

        {loading ? (
          <div className="h-64 bg-slate-200 rounded-xl animate-pulse" />
        ) : reportType === "daily-sales" && data && typeof data === "object" && "daily" in data ? (
          <ReportDailySales data={data as { daily: { date: string; total: number; count: number; tax: number }[]; grandTotal: number; totalTax: number }} formatCurrency={formatCurrency} />
        ) : reportType === "revenue" && data && typeof data === "object" ? (
          <ReportRevenue data={data as { daily: { date: string; total: number }[]; monthly: { month: string; total: number }[]; yearly: { year: string; total: number }[] }} formatCurrency={formatCurrency} />
        ) : reportType === "gst" && data && typeof data === "object" && "daily" in data ? (
          <ReportGst data={data as { daily: { date: string; revenue: number; tax: number; cgst: number; sgst: number; igst: number }[]; summary: { totalRevenue: number; totalTax: number; totalCgst: number; totalSgst: number; totalIgst: number } }} formatCurrency={formatCurrency} />
        ) : reportType === "inventory" && data && typeof data === "object" ? (
          <ReportInventory data={data as { fastMoving: { name: string; qtySold: number }[]; slowMoving: { name: string; qtySold: number }[] }} />
        ) : reportType === "staff" && data && typeof data === "object" && "byStaff" in data ? (
          <ReportStaff data={data as { byStaff: { name: string; count: number; total: number }[] }} formatCurrency={formatCurrency} />
        ) : reportType === "outlet" && data && typeof data === "object" && "comparison" in data ? (
          <ReportOutlet data={data as { comparison: { outletName: string; total: number }[] }} formatCurrency={formatCurrency} />
        ) : (
          <div className="p-8 text-center text-slate-500 bg-white rounded-xl border border-slate-200">No data for this report. Adjust dates or select another report.</div>
        )}
      </div>
    </Layout>
  );
}

function ReportDailySales({ data, formatCurrency }: { data: { daily: { date: string; total: number; count: number; tax: number }[]; grandTotal: number; totalTax: number }; formatCurrency: (n: number) => string }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
      <div className="p-4 border-b border-slate-200 flex gap-6">
        <span><strong>Total sales:</strong> {formatCurrency(data.grandTotal)}</span>
        <span><strong>Total GST:</strong> {formatCurrency(data.totalTax)}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50"><tr><th className="text-left px-4 py-3">Date</th><th className="text-right px-4 py-3">Sales</th><th className="text-right px-4 py-3">Invoices</th><th className="text-right px-4 py-3">GST</th></tr></thead>
          <tbody>
            {data.daily.map((r) => (
              <tr key={r.date} className="border-t border-slate-100"><td className="px-4 py-2">{r.date}</td><td className="text-right px-4 py-2">{formatCurrency(r.total)}</td><td className="text-right px-4 py-2">{r.count}</td><td className="text-right px-4 py-2">{formatCurrency(r.tax)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ReportRevenue({ data, formatCurrency }: { data: { daily: { date: string; total: number }[]; monthly: { month: string; total: number }[]; yearly: { year: string; total: number }[] }; formatCurrency: (n: number) => string }) {
  return (
    <div className="space-y-6">
      {data.yearly?.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <h3 className="p-4 border-b border-slate-200 font-semibold">Yearly revenue</h3>
          <table className="w-full text-sm"><thead className="bg-slate-50"><tr><th className="text-left px-4 py-3">Year</th><th className="text-right px-4 py-3">Revenue</th></tr></thead><tbody>
            {data.yearly.map((r) => <tr key={r.year} className="border-t border-slate-100"><td className="px-4 py-2">{r.year}</td><td className="text-right px-4 py-2">{formatCurrency(r.total)}</td></tr>)}
          </tbody></table>
        </div>
      )}
      {data.monthly?.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <h3 className="p-4 border-b border-slate-200 font-semibold">Monthly revenue</h3>
          <table className="w-full text-sm"><thead className="bg-slate-50"><tr><th className="text-left px-4 py-3">Month</th><th className="text-right px-4 py-3">Revenue</th></tr></thead><tbody>
            {data.monthly.map((r) => <tr key={r.month} className="border-t border-slate-100"><td className="px-4 py-2">{r.month}</td><td className="text-right px-4 py-2">{formatCurrency(r.total)}</td></tr>)}
          </tbody></table>
        </div>
      )}
      {data.daily?.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <h3 className="p-4 border-b border-slate-200 font-semibold">Daily revenue (sample)</h3>
          <div className="overflow-x-auto max-h-64 overflow-y-auto">
            <table className="w-full text-sm"><thead className="bg-slate-50"><tr><th className="text-left px-4 py-3">Date</th><th className="text-right px-4 py-3">Revenue</th></tr></thead><tbody>
              {data.daily.slice(0, 31).map((r) => <tr key={r.date} className="border-t border-slate-100"><td className="px-4 py-2">{r.date}</td><td className="text-right px-4 py-2">{formatCurrency(r.total)}</td></tr>)}
            </tbody></table>
          </div>
        </div>
      )}
    </div>
  );
}

function ReportGst({ data, formatCurrency }: { data: { daily: { date: string; revenue: number; tax: number; cgst: number; sgst: number; igst: number }[]; summary: { totalRevenue: number; totalTax: number; totalCgst: number; totalSgst: number; totalIgst: number } }; formatCurrency: (n: number) => string }) {
  const s = data.summary;
  return (
    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
      <div className="p-4 border-b border-slate-200 grid grid-cols-2 md:grid-cols-5 gap-4 text-sm">
        <span><strong>Revenue:</strong> {formatCurrency(s.totalRevenue)}</span>
        <span><strong>Total GST:</strong> {formatCurrency(s.totalTax)}</span>
        <span><strong>CGST:</strong> {formatCurrency(s.totalCgst)}</span>
        <span><strong>SGST:</strong> {formatCurrency(s.totalSgst)}</span>
        <span><strong>IGST:</strong> {formatCurrency(s.totalIgst)}</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50"><tr><th className="text-left px-4 py-3">Date</th><th className="text-right px-4 py-3">Revenue</th><th className="text-right px-4 py-3">GST</th><th className="text-right px-4 py-3">CGST</th><th className="text-right px-4 py-3">SGST</th><th className="text-right px-4 py-3">IGST</th></tr></thead>
          <tbody>
            {data.daily.map((r) => (
              <tr key={r.date} className="border-t border-slate-100">
                <td className="px-4 py-2">{r.date}</td>
                <td className="text-right px-4 py-2">{formatCurrency(r.revenue)}</td>
                <td className="text-right px-4 py-2">{formatCurrency(r.tax)}</td>
                <td className="text-right px-4 py-2">{formatCurrency(r.cgst)}</td>
                <td className="text-right px-4 py-2">{formatCurrency(r.sgst)}</td>
                <td className="text-right px-4 py-2">{formatCurrency(r.igst)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ReportInventory({ data }: { data: { fastMoving: { name: string; qtySold: number }[]; slowMoving: { name: string; qtySold: number }[] } }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <h3 className="p-4 border-b border-slate-200 font-semibold text-emerald-700">Fast moving</h3>
        <table className="w-full text-sm"><thead className="bg-slate-50"><tr><th className="text-left px-4 py-3">Product</th><th className="text-right px-4 py-3">Qty sold</th></tr></thead><tbody>
          {(data.fastMoving ?? []).map((r, i) => <tr key={i} className="border-t border-slate-100"><td className="px-4 py-2">{r.name}</td><td className="text-right px-4 py-2">{r.qtySold}</td></tr>)}
        </tbody></table>
      </div>
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <h3 className="p-4 border-b border-slate-200 font-semibold text-amber-700">Slow moving</h3>
        <table className="w-full text-sm"><thead className="bg-slate-50"><tr><th className="text-left px-4 py-3">Product</th><th className="text-right px-4 py-3">Qty sold</th></tr></thead><tbody>
          {(data.slowMoving ?? []).map((r, i) => <tr key={i} className="border-t border-slate-100"><td className="px-4 py-2">{r.name}</td><td className="text-right px-4 py-2">{r.qtySold}</td></tr>)}
        </tbody></table>
      </div>
    </div>
  );
}

function ReportStaff({ data, formatCurrency }: { data: { byStaff: { name: string; count: number; total: number }[] }; formatCurrency: (n: number) => string }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
      <table className="w-full text-sm">
        <thead className="bg-slate-50"><tr><th className="text-left px-4 py-3">Staff</th><th className="text-right px-4 py-3">Invoices</th><th className="text-right px-4 py-3">Sales</th></tr></thead>
        <tbody>
          {data.byStaff.map((r, i) => (
            <tr key={i} className="border-t border-slate-100"><td className="px-4 py-2">{r.name}</td><td className="text-right px-4 py-2">{r.count}</td><td className="text-right px-4 py-2">{formatCurrency(r.total)}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ReportOutlet({ data, formatCurrency }: { data: { comparison: { outletName: string; total: number }[] }; formatCurrency: (n: number) => string }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
      <table className="w-full text-sm">
        <thead className="bg-slate-50"><tr><th className="text-left px-4 py-3">Outlet</th><th className="text-right px-4 py-3">Sales</th></tr></thead>
        <tbody>
          {data.comparison.map((r, i) => (
            <tr key={i} className="border-t border-slate-100"><td className="px-4 py-2">{r.outletName}</td><td className="text-right px-4 py-2">{formatCurrency(r.total)}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
