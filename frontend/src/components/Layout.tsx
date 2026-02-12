import { useState, useRef, useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { fetchWithAuth } from "../lib/api";
import AIChat from "./AIChat";

interface NavNotifications {
  overdueCount: number;
  faultCount: number;
  highSeverityCount: number;
}

const nav = (role: string) => [
  { path: "/", label: "Dashboard", icon: "📊" },
  { path: "/billing", label: "New Bill", icon: "🧾" },
  { path: "/invoices", label: "Invoices", icon: "📄" },
  { path: "/payments", label: "Payments", icon: "💰" },
  { path: "/products", label: "Products", icon: "📦" },
  { path: "/inventory", label: "Inventory", icon: "📋" },
  { path: "/customers", label: "Customers", icon: "👥" },
  { path: "/outlets", label: "Outlets", icon: "🏪" },
  { path: "/daily-closing", label: "Daily Closing", icon: "🔒" },
  { path: "/reports", label: "Reporting & Analytics", icon: "📈" },
  { path: "/analytics", label: "Analytics", icon: "📊" },
  { path: "/predictions", label: "Predictions", icon: "🔮" },
  { path: "/decision-support", label: "Decision Support", icon: "🎯" },
  ...(role === "ADMIN" || role === "ACCOUNTANT" ? [{ path: "/faults", label: "Fault Detection", icon: "🔍" }, { path: "/benchmarks", label: "Trust & Benchmark", icon: "📐" }] : []),
  { path: "/notifications", label: "Notifications", icon: "🔔" },
  { path: "/settings", label: "Settings", icon: "⚙️" },
];

export default function Layout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, company, outlet, outlets, setOutlet, logout, getHeaders } = useAuth();
  const [showOutletMenu, setShowOutletMenu] = useState(false);
  const [showNotificationPanel, setShowNotificationPanel] = useState(false);
  const [notifications, setNotifications] = useState<NavNotifications>({ overdueCount: 0, faultCount: 0, highSeverityCount: 0 });
  const outletMenuRef = useRef<HTMLDivElement>(null);
  const notificationRef = useRef<HTMLDivElement>(null);

  const canViewFaults = user?.role === "ADMIN" || user?.role === "ACCOUNTANT";
  const totalNotificationCount = notifications.overdueCount + notifications.faultCount;

  useEffect(() => {
    const load = () => {
      fetchWithAuth("/api/dashboard/summary", { headers: getHeaders() })
        .then((r) => r.ok ? r.json() : null)
        .then((data) => {
          if (data) setNotifications((prev) => ({ ...prev, overdueCount: data.overdueInvoices ?? 0 }));
        })
        .catch(() => {});
      if (canViewFaults) {
        fetchWithAuth("/api/guard/status", { headers: getHeaders() })
          .then((r) => r.ok ? r.json() : null)
          .then((data) => {
            if (data) setNotifications((prev) => ({ ...prev, faultCount: data.faultCount ?? 0, highSeverityCount: data.highSeverityCount ?? 0 }));
          })
          .catch(() => {});
      }
    };
    load();
    const id = setInterval(load, 2 * 60 * 1000);
    return () => clearInterval(id);
  }, [getHeaders, canViewFaults]);

  useEffect(() => {
    if (!showOutletMenu) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (outletMenuRef.current && !outletMenuRef.current.contains(e.target as Node)) {
        setShowOutletMenu(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showOutletMenu]);

  useEffect(() => {
    if (!showNotificationPanel) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (notificationRef.current && !notificationRef.current.contains(e.target as Node)) {
        setShowNotificationPanel(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showNotificationPanel]);

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  return (
    <div className="min-h-screen flex">
      <aside className="w-64 bg-slate-900 text-white flex flex-col">
        <div className="p-6 border-b border-slate-700">
          <Link to="/" className="flex items-center gap-2">
            <span className="text-2xl font-bold text-brand-400">BetaMind</span>
          </Link>
          <p className="text-xs text-slate-400 mt-1">AI Billing & BI</p>
        </div>
        <div className="relative px-3 py-2 border-b border-slate-700/50" ref={notificationRef}>
          <button
            type="button"
            onClick={() => setShowNotificationPanel(!showNotificationPanel)}
            className="flex items-center gap-2 w-full px-3 py-2 rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white transition-colors relative"
            aria-label="Notifications"
          >
            <span className="text-xl" title="Notifications">🔔</span>
            {totalNotificationCount > 0 && (
              <span className="absolute top-1 left-7 min-w-[18px] h-[18px] flex items-center justify-center rounded-full bg-red-500 text-white text-xs font-bold px-1">
                {totalNotificationCount > 99 ? "99+" : totalNotificationCount}
              </span>
            )}
            <span className="text-sm font-medium">Notifications</span>
          </button>
          {showNotificationPanel && (
            <div className="absolute left-3 right-3 mt-1 bg-slate-800 rounded-lg shadow-xl border border-slate-600 overflow-hidden z-20">
              <div className="p-2 border-b border-slate-600 text-xs font-semibold text-slate-400 uppercase tracking-wide">
                Updates &amp; alerts
              </div>
              <div className="max-h-56 overflow-y-auto">
                {notifications.overdueCount > 0 && (
                  <Link
                    to="/invoices?overdue=true"
                    onClick={() => setShowNotificationPanel(false)}
                    className="flex items-center gap-3 px-3 py-2.5 hover:bg-slate-700 text-amber-300 hover:text-amber-200 transition-colors"
                  >
                    <span>⚠️</span>
                    <div className="text-left flex-1 min-w-0">
                      <p className="font-medium text-sm text-white">{notifications.overdueCount} overdue invoice{notifications.overdueCount !== 1 ? "s" : ""}</p>
                      <p className="text-xs text-slate-400">View and follow up</p>
                    </div>
                  </Link>
                )}
                {canViewFaults && notifications.faultCount > 0 && (
                  <Link
                    to="/faults"
                    onClick={() => setShowNotificationPanel(false)}
                    className={`flex items-center gap-3 px-3 py-2.5 hover:bg-slate-700 transition-colors ${notifications.highSeverityCount > 0 ? "text-red-400 hover:text-red-300" : "text-amber-300 hover:text-amber-200"}`}
                  >
                    <span>{notifications.highSeverityCount > 0 ? "🚨" : "🔍"}</span>
                    <div className="text-left flex-1 min-w-0">
                      <p className="font-medium text-sm text-white">{notifications.faultCount} fault{notifications.faultCount !== 1 ? "s" : ""} detected</p>
                      <p className="text-xs text-slate-400">{notifications.highSeverityCount > 0 ? `${notifications.highSeverityCount} high severity` : "Review fault detection"}</p>
                    </div>
                  </Link>
                )}
                {totalNotificationCount === 0 && (
                  <div className="px-3 py-4 text-center text-slate-500 text-sm">No new alerts</div>
                )}
              </div>
            </div>
          )}
        </div>
        <nav className="flex-1 p-3 space-y-1">
          {nav(user?.role ?? "").map((item) => (
            <Link
              key={item.path}
              to={item.path}
              className={`flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${
                location.pathname === item.path ||
                (item.path !== "/" && location.pathname.startsWith(item.path))
                  ? "bg-brand-600 text-white"
                  : "text-slate-300 hover:bg-slate-800 hover:text-white"
              }`}
            >
              <span>{item.icon}</span>
              <span className="font-medium">{item.label}</span>
            </Link>
          ))}
        </nav>
        <div className="p-4 border-t border-slate-700">
          <p className="text-sm text-slate-400 truncate">{company?.name}</p>
          {outlets.length > 1 ? (
            <div className="relative mt-1" ref={outletMenuRef}>
              <button
                onClick={() => setShowOutletMenu(!showOutletMenu)}
                className="flex items-center gap-1 text-xs text-slate-500 hover:text-white truncate w-full text-left"
              >
                <span className="truncate">{outlet?.name ?? "Select outlet"}</span>
                <span className="shrink-0">▼</span>
              </button>
              {showOutletMenu && (
                <div className="absolute bottom-full left-0 right-0 mb-1 bg-slate-800 rounded-lg shadow-lg border border-slate-700 overflow-hidden z-10">
                  {outlets.map((o) => (
                    <button
                      key={o.id}
                      onClick={() => { setOutlet(o.id); setShowOutletMenu(false); }}
                      className={`block w-full px-3 py-2 text-left text-xs hover:bg-slate-700 ${o.id === outlet?.id ? "text-brand-400 font-medium" : "text-slate-300"}`}
                    >
                      {o.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-500 truncate">{outlet?.name}</p>
          )}
          <p className="text-xs text-slate-400 mt-1 truncate">{user?.name}</p>
          <button
            onClick={handleLogout}
            className="mt-2 text-sm text-slate-400 hover:text-red-400 transition-colors"
          >
            Logout
          </button>
        </div>
      </aside>
      <main className="flex-1 overflow-auto bg-slate-50">
        {children}
      </main>
      <AIChat />
    </div>
  );
}
