import { useState, useEffect } from "react";
import { useSearchParams, Link } from "react-router-dom";
import Layout from "../components/Layout";
import { useAuth } from "../hooks/useAuth";
import { fetchWithAuth } from "../lib/api";

interface Customer {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  gstin?: string;
  address?: string;
  outstandingDues?: number;
}

const formatCurrency = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(n);

export default function Customers() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [gstin, setGstin] = useState("");
  const [address, setAddress] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  const [showForm, setShowForm] = useState(searchParams.get("add") === "1");
  const [loading, setLoading] = useState(false);
  const { getHeaders } = useAuth();

  useEffect(() => {
    if (searchParams.get("add") === "1") setShowForm(true);
  }, [searchParams]);

  useEffect(() => {
    fetchWithAuth("/api/customers", { headers: getHeaders() })
      .then((r) => r.ok ? r.json() : [])
      .then((data) => setCustomers(Array.isArray(data) ? data : []))
      .catch(() => setCustomers([]));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetchWithAuth("/api/customers", {
        method: "POST",
        headers: getHeaders(),
        body: JSON.stringify({ name, phone, email, gstin: gstin || undefined, address: address || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setCustomers([...customers, { ...data, outstandingDues: 0 }]);
      setName("");
      setPhone("");
      setEmail("");
      setGstin("");
      setAddress("");
      setShowForm(false);
      setSearchParams({});
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Layout>
      <div className="p-8">
        <div className="flex justify-between items-center mb-6">
          <h1 className="text-2xl font-bold text-slate-800">Customers</h1>
          <div className="flex gap-2">
            <Link
              to="/billing"
              className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 font-medium hover:bg-slate-50"
            >
              New Bill
            </Link>
            <button
            onClick={() => { setShowForm(!showForm); setSearchParams({}); }}
            className="px-4 py-2 rounded-lg bg-brand-600 text-white font-medium hover:bg-brand-500"
          >
            {showForm ? "Cancel" : "+ Add Customer"}
          </button>
          </div>
        </div>
        {showForm && (
          <form onSubmit={handleSubmit} className="mb-6 p-4 bg-white rounded-xl shadow-sm border border-slate-200 max-w-md">
            <h2 className="font-semibold text-slate-800 mb-3">New customer</h2>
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
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Phone"
                className="w-full px-4 py-2 rounded-lg border border-slate-200"
              />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email"
                className="w-full px-4 py-2 rounded-lg border border-slate-200"
              />
              <input
                type="text"
                value={gstin}
                onChange={(e) => setGstin(e.target.value)}
                placeholder="GSTIN (15-digit)"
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
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
          <table className="w-full">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                <th className="text-left px-4 py-3 font-medium text-slate-600">Name</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600">Phone</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600">Email</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600">GSTIN</th>
                <th className="text-right px-4 py-3 font-medium text-slate-600">Outstanding</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c.id} className="border-b border-slate-100 hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <Link to={`/customers/${c.id}`} className="font-medium text-brand-600 hover:underline">
                      {c.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{c.phone ?? "—"}</td>
                  <td className="px-4 py-3 text-slate-600">{c.email ?? "—"}</td>
                  <td className="px-4 py-3 text-slate-600">{c.gstin ?? "—"}</td>
                  <td className="px-4 py-3 text-right">
                    {(c.outstandingDues ?? 0) > 0 ? (
                      <span className="font-medium text-amber-600">{formatCurrency(c.outstandingDues!)}</span>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Layout>
  );
}
