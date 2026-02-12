import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import Layout from "../components/Layout";
import { useAuth } from "../hooks/useAuth";
import { fetchWithAuth } from "../lib/api";

interface Outlet {
  id: string;
  name: string;
  address?: string;
  isActive: boolean;
}

export default function Outlets() {
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [loading, setLoading] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editAddress, setEditAddress] = useState("");
  const { getHeaders, user } = useAuth();

  const loadOutlets = () => {
    fetchWithAuth("/api/outlets", { headers: getHeaders() })
      .then((r) => r.ok ? r.json() : [])
      .then((data) => setOutlets(Array.isArray(data) ? data : []))
      .catch(() => setOutlets([]));
  };

  useEffect(() => {
    loadOutlets();
  }, [getHeaders]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetchWithAuth("/api/outlets", {
        method: "POST",
        headers: getHeaders(),
        body: JSON.stringify({ name, address: address || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setOutlets((prev) => [...prev, data]);
      setName("");
      setAddress("");
      setShowForm(false);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed");
    } finally {
      setLoading(false);
    }
  };

  const canAdd = user?.role === "ADMIN";
  const canEdit = user?.role === "ADMIN";

  const startEdit = (o: Outlet) => {
    setEditingId(o.id);
    setEditName(o.name);
    setEditAddress(o.address ?? "");
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingId) return;
    setLoading(true);
    try {
      const res = await fetchWithAuth(`/api/outlets/${editingId}`, {
        method: "PATCH",
        headers: getHeaders(),
        body: JSON.stringify({ name: editName, address: editAddress || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setOutlets((prev) => prev.map((o) => (o.id === editingId ? { ...o, ...data } : o)));
      setEditingId(null);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Layout>
      <div className="p-8">
        <div className="flex justify-between items-center mb-6">
          <h1 className="text-2xl font-bold text-slate-800">Outlets</h1>
          <div className="flex gap-2">
            <Link
              to="/billing"
              className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 font-medium hover:bg-slate-50"
            >
              New Bill
            </Link>
            {canAdd && (
              <button
                onClick={() => setShowForm(!showForm)}
                className="px-4 py-2 rounded-lg bg-brand-600 text-white font-medium hover:bg-brand-500"
              >
                {showForm ? "Cancel" : "+ Add Outlet"}
              </button>
            )}
          </div>
        </div>
        {showForm && canAdd && (
          <form onSubmit={handleSubmit} className="mb-6 p-4 bg-white rounded-xl shadow-sm border border-slate-200 max-w-md">
            <h2 className="font-semibold text-slate-800 mb-3">New outlet</h2>
            <div className="space-y-3">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Name *"
                required
                className="w-full px-4 py-2 rounded-lg border border-slate-200"
              />
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Address"
                className="w-full px-4 py-2 rounded-lg border border-slate-200"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="mt-4 px-4 py-2 rounded-lg bg-brand-600 text-white font-medium disabled:opacity-50"
            >
              {loading ? "Adding..." : "Add"}
            </button>
          </form>
        )}
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {outlets.map((o) => (
            <div
              key={o.id}
              className="p-5 bg-white rounded-xl shadow-sm border border-slate-200 hover:shadow-md transition-shadow"
            >
              {editingId === o.id && canEdit ? (
                <form onSubmit={handleEditSubmit} className="space-y-3">
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    placeholder="Name *"
                    required
                    className="w-full px-4 py-2 rounded-lg border border-slate-200"
                  />
                  <input
                    type="text"
                    value={editAddress}
                    onChange={(e) => setEditAddress(e.target.value)}
                    placeholder="Address"
                    className="w-full px-4 py-2 rounded-lg border border-slate-200"
                  />
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={loading}
                      className="px-3 py-1.5 rounded-lg bg-brand-600 text-white text-sm font-medium disabled:opacity-50"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-sm"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="font-semibold text-slate-800">{o.name}</h3>
                      {o.address && (
                        <p className="text-sm text-slate-500 mt-1">{o.address}</p>
                      )}
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-xs font-medium ${
                        o.isActive ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {o.isActive ? "Active" : "Inactive"}
                    </span>
                  </div>
                  {canEdit && (
                    <button
                      onClick={() => startEdit(o)}
                      className="mt-3 text-sm text-brand-600 hover:text-brand-500"
                    >
                      Edit
                    </button>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      </div>
    </Layout>
  );
}
