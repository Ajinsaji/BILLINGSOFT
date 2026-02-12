import { useState, useEffect } from "react";
import Layout from "../components/Layout";
import { useAuth } from "../hooks/useAuth";
import { fetchWithAuth } from "../lib/api";

type Tab = "profile" | "users" | "activity" | "staff";

interface AuditLog {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  createdAt: string;
  user?: { name: string; email: string; role: string } | null;
}

interface StaffRow {
  userId: string;
  name: string;
  email: string;
  count: number;
  total: number;
}

export default function Settings() {
  const { user, company, outlet, getHeaders } = useAuth();
  const [tab, setTab] = useState<Tab>("profile");
  const [users, setUsers] = useState<{ id: string; name: string; email: string; role: string; outletName: string | null; isActive: boolean }[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [invoiceByStaff, setInvoiceByStaff] = useState<StaffRow[]>([]);
  const [paymentByStaff, setPaymentByStaff] = useState<StaffRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [addUser, setAddUser] = useState(false);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState("STAFF");

  const canManageUsers = user?.role === "ADMIN";
  const canViewActivity = user?.role === "ADMIN" || user?.role === "ACCOUNTANT";

  useEffect(() => {
    if (tab === "users" && canManageUsers) {
      setLoading(true);
      fetchWithAuth("/api/users", { headers: getHeaders() })
        .then((r) => (r.ok ? r.json() : []))
        .then(setUsers)
        .catch(() => setUsers([]))
        .finally(() => setLoading(false));
    }
  }, [tab, canManageUsers]);

  useEffect(() => {
    if (tab === "activity" && canViewActivity) {
      setLoading(true);
      fetchWithAuth("/api/audit-logs?limit=50", { headers: getHeaders() })
        .then((r) => r.ok ? r.json() : { logs: [] })
        .then((data) => setAuditLogs(data.logs ?? []))
        .catch(() => setAuditLogs([]))
        .finally(() => setLoading(false));
    }
  }, [tab, canViewActivity]);

  useEffect(() => {
    if (tab === "staff" && canViewActivity) {
      setLoading(true);
      Promise.all([
        fetchWithAuth("/api/staff-reports/invoices", { headers: getHeaders() }).then((r) => (r.ok ? r.json() : {})),
        fetchWithAuth("/api/staff-reports/payments", { headers: getHeaders() }).then((r) => (r.ok ? r.json() : {})),
      ])
        .then(([inv, pay]) => {
          setInvoiceByStaff(inv.byStaff ?? []);
          setPaymentByStaff(pay.byStaff ?? []);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }
  }, [tab, canViewActivity]);

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetchWithAuth("/api/users", {
        method: "POST",
        headers: getHeaders(),
        body: JSON.stringify({ name: newName, email: newEmail, password: newPassword, role: newRole }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setUsers((prev) => [...prev, { ...data, outletName: null, isActive: true }]);
      setAddUser(false);
      setNewName("");
      setNewEmail("");
      setNewPassword("");
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed");
    } finally {
      setLoading(false);
    }
  };

  const formatDate = (s: string) => new Date(s).toLocaleString("en-IN");
  const formatCurrency = (n: number) =>
    new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(n);

  return (
    <Layout>
      <div className="p-8 max-w-4xl">
        <h1 className="text-2xl font-bold text-slate-800 mb-6">Settings</h1>
        <div className="flex gap-2 mb-6 border-b border-slate-200">
          <button
            onClick={() => setTab("profile")}
            className={`px-4 py-2 font-medium ${tab === "profile" ? "text-brand-600 border-b-2 border-brand-600" : "text-slate-600 hover:text-slate-800"}`}
          >
            Profile
          </button>
          {canManageUsers && (
            <button
              onClick={() => setTab("users")}
              className={`px-4 py-2 font-medium ${tab === "users" ? "text-brand-600 border-b-2 border-brand-600" : "text-slate-600 hover:text-slate-800"}`}
            >
              Users
            </button>
          )}
          {canViewActivity && (
            <>
              <button
                onClick={() => setTab("activity")}
                className={`px-4 py-2 font-medium ${tab === "activity" ? "text-brand-600 border-b-2 border-brand-600" : "text-slate-600 hover:text-slate-800"}`}
              >
                Activity logs
              </button>
              <button
                onClick={() => setTab("staff")}
                className={`px-4 py-2 font-medium ${tab === "staff" ? "text-brand-600 border-b-2 border-brand-600" : "text-slate-600 hover:text-slate-800"}`}
              >
                Staff reports
              </button>
            </>
          )}
        </div>

        {tab === "profile" && (
          <div className="space-y-6">
            <div className="p-5 bg-white rounded-xl shadow-sm border border-slate-200">
              <h2 className="font-semibold text-slate-800 mb-3">Profile</h2>
              <dl className="space-y-2 text-sm">
                <div>
                  <dt className="text-slate-500">Name</dt>
                  <dd className="font-medium text-slate-800">{user?.name}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Email</dt>
                  <dd className="font-medium text-slate-800">{user?.email}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Role</dt>
                  <dd className="font-medium text-slate-800">{user?.role}</dd>
                </div>
              </dl>
            </div>
            <div className="p-5 bg-white rounded-xl shadow-sm border border-slate-200">
              <h2 className="font-semibold text-slate-800 mb-3">Company</h2>
              <dl className="space-y-2 text-sm">
                <div>
                  <dt className="text-slate-500">Company Name</dt>
                  <dd className="font-medium text-slate-800">{company?.name}</dd>
                </div>
              </dl>
            </div>
            <div className="p-5 bg-white rounded-xl shadow-sm border border-slate-200">
              <h2 className="font-semibold text-slate-800 mb-3">Current Outlet</h2>
              <dl className="space-y-2 text-sm">
                <div>
                  <dt className="text-slate-500">Outlet</dt>
                  <dd className="font-medium text-slate-800">{outlet?.name}</dd>
                </div>
              </dl>
            </div>
          </div>
        )}

        {tab === "users" && canManageUsers && (
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="font-semibold text-slate-800">Team members</h2>
              <button
                onClick={() => setAddUser(!addUser)}
                className="px-4 py-2 rounded-lg bg-brand-600 text-white font-medium hover:bg-brand-500"
              >
                {addUser ? "Cancel" : "+ Add user"}
              </button>
            </div>
            {addUser && (
              <form onSubmit={handleAddUser} className="p-4 bg-white rounded-xl border border-slate-200 space-y-3">
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Name"
                  required
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="Email"
                  required
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Password (min 6)"
                  required
                  minLength={6}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                />
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200"
                >
                  <option value="STAFF">Staff</option>
                  <option value="ACCOUNTANT">Accountant</option>
                  <option value="ADMIN">Admin</option>
                </select>
                <button type="submit" disabled={loading} className="px-4 py-2 rounded-lg bg-brand-600 text-white font-medium disabled:opacity-50">
                  Add
                </button>
              </form>
            )}
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
              <table className="w-full">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium text-slate-600">Name</th>
                    <th className="text-left px-4 py-3 font-medium text-slate-600">Email</th>
                    <th className="text-left px-4 py-3 font-medium text-slate-600">Role</th>
                    <th className="text-left px-4 py-3 font-medium text-slate-600">Outlet</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id} className="border-b border-slate-100">
                      <td className="px-4 py-3 font-medium text-slate-800">{u.name}</td>
                      <td className="px-4 py-3 text-slate-600">{u.email}</td>
                      <td className="px-4 py-3">
                        <span className="px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-700">{u.role}</span>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{u.outletName ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "activity" && canViewActivity && (
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
            <h2 className="px-6 py-4 font-semibold text-slate-800 border-b border-slate-200">User activity logs</h2>
            <div className="overflow-x-auto max-h-96 overflow-y-auto">
              <table className="w-full">
                <thead className="bg-slate-50 border-b border-slate-200 sticky top-0">
                  <tr>
                    <th className="text-left px-4 py-3 font-medium text-slate-600">Time</th>
                    <th className="text-left px-4 py-3 font-medium text-slate-600">User</th>
                    <th className="text-left px-4 py-3 font-medium text-slate-600">Action</th>
                    <th className="text-left px-4 py-3 font-medium text-slate-600">Entity</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((log) => (
                    <tr key={log.id} className="border-b border-slate-100">
                      <td className="px-4 py-3 text-sm text-slate-600">{formatDate(log.createdAt)}</td>
                      <td className="px-4 py-3 text-sm">{log.user?.name ?? "—"}</td>
                      <td className="px-4 py-3">
                        <span className="px-2 py-0.5 rounded text-xs font-medium bg-brand-100 text-brand-800">{log.action}</span>
                      </td>
                      <td className="px-4 py-3 text-sm text-slate-600">{log.entity}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {auditLogs.length === 0 && !loading && (
              <p className="px-6 py-8 text-center text-slate-500">No activity yet</p>
            )}
          </div>
        )}

        {tab === "staff" && canViewActivity && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
              <h2 className="px-6 py-4 font-semibold text-slate-800 border-b border-slate-200">Invoices by staff (last 30 days)</h2>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="text-left px-4 py-3 font-medium text-slate-600">Staff</th>
                      <th className="text-right px-4 py-3 font-medium text-slate-600">Count</th>
                      <th className="text-right px-4 py-3 font-medium text-slate-600">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoiceByStaff.map((s) => (
                      <tr key={s.userId} className="border-b border-slate-100">
                        <td className="px-4 py-3 font-medium text-slate-800">{s.name}</td>
                        <td className="px-4 py-3 text-right text-slate-600">{s.count}</td>
                        <td className="px-4 py-3 text-right font-medium">{formatCurrency(s.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
              <h2 className="px-6 py-4 font-semibold text-slate-800 border-b border-slate-200">Payments by staff (last 30 days)</h2>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="text-left px-4 py-3 font-medium text-slate-600">Staff</th>
                      <th className="text-right px-4 py-3 font-medium text-slate-600">Count</th>
                      <th className="text-right px-4 py-3 font-medium text-slate-600">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paymentByStaff.map((s) => (
                      <tr key={s.userId} className="border-b border-slate-100">
                        <td className="px-4 py-3 font-medium text-slate-800">{s.name}</td>
                        <td className="px-4 py-3 text-right text-slate-600">{s.count}</td>
                        <td className="px-4 py-3 text-right font-medium">{formatCurrency(s.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </Layout>
  );
}
