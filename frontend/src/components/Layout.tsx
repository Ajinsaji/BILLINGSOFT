import { useState, useRef, useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import AIChat from "./AIChat";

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
  { path: "/reports", label: "Reports", icon: "📈" },
  ...(role === "ADMIN" || role === "ACCOUNTANT" ? [{ path: "/faults", label: "Fault Detection", icon: "🔍" }] : []),
  { path: "/settings", label: "Settings", icon: "⚙️" },
];

export default function Layout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, company, outlet, outlets, setOutlet, logout } = useAuth();
  const [showOutletMenu, setShowOutletMenu] = useState(false);
  const outletMenuRef = useRef<HTMLDivElement>(null);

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
