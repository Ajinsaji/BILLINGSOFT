import { useState, useEffect } from "react";
import { useSearchParams, Link } from "react-router-dom";
import Layout from "../components/Layout";
import { useAuth } from "../hooks/useAuth";
import { fetchWithAuth } from "../lib/api";

interface Product {
  id: string;
  name: string;
  price: string;
  sku?: string;
  barcode?: string | null;
  stock?: number;
  trackStock?: boolean;
  lowStockThreshold?: number | null;
}

export default function Products() {
  const [products, setProducts] = useState<Product[]>([]);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [taxSlab, setTaxSlab] = useState(0);
  const [taxSlabs, setTaxSlabs] = useState<{ value: number; label: string }[]>([]);
  const [initialStock, setInitialStock] = useState("0");
  const [lowStockThreshold, setLowStockThreshold] = useState("5");
  const [searchParams, setSearchParams] = useSearchParams();
  const [showForm, setShowForm] = useState(searchParams.get("add") === "1");
  const [loading, setLoading] = useState(false);
  const { getHeaders } = useAuth();

  useEffect(() => {
    if (searchParams.get("add") === "1") setShowForm(true);
  }, [searchParams]);

  useEffect(() => {
    fetchWithAuth("/api/products", { headers: getHeaders() })
      .then((r) => r.ok ? r.json() : [])
      .then((data) => setProducts(Array.isArray(data) ? data : []))
      .catch(() => setProducts([]));
    fetch("/api/tax-slabs")
      .then((r) => r.json())
      .then(setTaxSlabs)
      .catch(() => setTaxSlabs([{ value: 0, label: "0%" }, { value: 5, label: "5%" }, { value: 12, label: "12%" }, { value: 18, label: "18%" }, { value: 28, label: "28%" }]));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetchWithAuth("/api/products", {
        method: "POST",
        headers: getHeaders(),
        body: JSON.stringify({
          name,
          price: parseFloat(price),
          taxSlab,
          initialStock: parseInt(initialStock, 10) || 0,
          lowStockThreshold: parseInt(lowStockThreshold, 10) || 5,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setProducts([...products, data]);
      setName("");
      setPrice("");
      setTaxSlab(0);
      setInitialStock("0");
      setLowStockThreshold("5");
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
          <h1 className="text-2xl font-bold text-slate-800">Products</h1>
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
            {showForm ? "Cancel" : "+ Add Product"}
          </button>
          </div>
        </div>
        {showForm && (
          <form onSubmit={handleSubmit} className="mb-6 p-4 bg-white rounded-xl shadow-sm border border-slate-200 max-w-md">
            <h2 className="font-semibold text-slate-800 mb-3">New product</h2>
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
                type="number"
                step="0.01"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="Price *"
                required
                className="w-full px-4 py-2 rounded-lg border border-slate-200"
              />
              <div>
                <label className="block text-sm text-slate-600 mb-1">GST Slab</label>
                <select
                  value={taxSlab}
                  onChange={(e) => setTaxSlab(Number(e.target.value))}
                  className="w-full px-4 py-2 rounded-lg border border-slate-200"
                >
                  {taxSlabs.map((s) => (
                    <option key={s.value} value={s.value}>{s.label}</option>
                  ))}
                </select>
              </div>
              <input
                type="number"
                min="0"
                value={initialStock}
                onChange={(e) => setInitialStock(e.target.value)}
                placeholder="Initial stock"
                className="w-full px-4 py-2 rounded-lg border border-slate-200"
              />
              <input
                type="number"
                min="0"
                value={lowStockThreshold}
                onChange={(e) => setLowStockThreshold(e.target.value)}
                placeholder="Low-stock threshold (alert when below)"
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
                <th className="text-left px-4 py-3 font-medium text-slate-600">Barcode</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600">Price</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600">Stock</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id} className="border-b border-slate-100 hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium text-slate-800">{p.name}</td>
                  <td className="px-4 py-3 text-slate-600 font-mono text-sm">{p.barcode ?? "—"}</td>
                  <td className="px-4 py-3 text-slate-600">₹{parseFloat(p.price).toFixed(2)}</td>
                  <td className="px-4 py-3 text-slate-600">
                    {p.trackStock !== false ? (p.stock ?? 0) : "—"}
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
