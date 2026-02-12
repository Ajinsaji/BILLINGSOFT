import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import Layout from "../components/Layout";
import { useAuth } from "../hooks/useAuth";
import { fetchWithAuth } from "../lib/api";

interface Product {
  id: string;
  name: string;
  price: string;
  stock?: number;
  trackStock?: boolean;
  unit: string;
  lowStockThreshold?: number | null;
}

interface MovementItem {
  productId: string;
  name: string;
  qtySold: number;
}

interface StockWithoutInvoice {
  productId: string;
  name: string;
  qtyReduced: number;
  items: { reason: string | null; qty: number; date: string }[];
}

export default function Inventory() {
  const [products, setProducts] = useState<Product[]>([]);
  const [deltas, setDeltas] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [fastMoving, setFastMoving] = useState<MovementItem[]>([]);
  const [slowMoving, setSlowMoving] = useState<MovementItem[]>([]);
  const [stockWithoutInvoice, setStockWithoutInvoice] = useState<StockWithoutInvoice[]>([]);
  const [showAnalysis, setShowAnalysis] = useState(false);
  const { getHeaders } = useAuth();

  useEffect(() => {
    fetchWithAuth("/api/products", { headers: getHeaders() })
      .then((r) => r.ok ? r.json() : [])
      .then((data) => setProducts(Array.isArray(data) ? data : []))
      .catch(() => setProducts([]));
  }, []);

  const loadMovementAnalysis = () => {
    fetchWithAuth("/api/inventory/movement-analysis", { headers: getHeaders() })
      .then((r) => r.ok ? r.json() : {})
      .then((data) => {
        setFastMoving(data.fastMoving ?? []);
        setSlowMoving(data.slowMoving ?? []);
        setShowAnalysis(true);
      })
      .catch(() => {});
  };

  const loadStockWithoutInvoice = () => {
    fetchWithAuth("/api/inventory/stock-without-invoice", { headers: getHeaders() })
      .then((r) => r.ok ? r.json() : {})
      .then((data) => setStockWithoutInvoice(data.items ?? []))
      .catch(() => setStockWithoutInvoice([]));
  };

  const adjustStock = async (productId: string) => {
    const d = parseInt(deltas[productId] ?? "0", 10);
    if (isNaN(d) || d === 0) return;
    try {
      const res = await fetchWithAuth(`/api/products/${productId}/stock`, {
        method: "PATCH",
        headers: getHeaders(),
        body: JSON.stringify({ quantity: d, reason: reasons[productId] || undefined }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setProducts((prev) =>
        prev.map((p) =>
          p.id === productId ? { ...p, stock: data.stock } : p
        )
      );
      setDeltas((prev) => ({ ...prev, [productId]: "" }));
      setReasons((prev) => ({ ...prev, [productId]: "" }));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed";
      alert(msg.includes("Insufficient stock") ? `🛡️ Guard: ${msg}` : msg);
    }
  };

  const threshold = (p: Product) => p.lowStockThreshold ?? 5;
  const lowStockCount = products.filter(
    (p) => p.trackStock !== false && (p.stock ?? 0) < threshold(p)
  ).length;

  return (
    <Layout>
      <div className="p-8">
        <div className="flex justify-between items-center mb-6 flex-wrap gap-2">
          <h1 className="text-2xl font-bold text-slate-800">Inventory</h1>
          <div className="flex items-center gap-2">
            {lowStockCount > 0 && (
              <span className="px-3 py-1 rounded-full bg-amber-100 text-amber-800 text-sm font-medium">
                {lowStockCount} low stock
              </span>
            )}
            <button
              onClick={loadMovementAnalysis}
              className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 font-medium hover:bg-slate-50"
            >
              Fast / slow moving
            </button>
            <button
              onClick={loadStockWithoutInvoice}
              className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 font-medium hover:bg-slate-50"
            >
              Stock without invoice
            </button>
            <Link
              to="/products"
              className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 font-medium hover:bg-slate-50"
            >
              Products
            </Link>
            <Link
              to="/billing"
              className="px-4 py-2 rounded-lg bg-brand-600 text-white font-medium hover:bg-brand-500"
            >
              New Bill
            </Link>
          </div>
        </div>

        {showAnalysis && (fastMoving.length > 0 || slowMoving.length > 0) && (
          <div className="mb-6 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4">
              <h3 className="font-semibold text-emerald-800 mb-2">Fast-moving products</h3>
              <ul className="space-y-1 text-sm">
                {fastMoving.slice(0, 5).map((m) => (
                  <li key={m.productId} className="flex justify-between">
                    <span className="truncate">{m.name}</span>
                    <span className="font-medium">{m.qtySold} sold</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4">
              <h3 className="font-semibold text-amber-800 mb-2">Slow-moving products</h3>
              <ul className="space-y-1 text-sm">
                {slowMoving.slice(0, 5).map((m) => (
                  <li key={m.productId} className="flex justify-between">
                    <span className="truncate">{m.name}</span>
                    <span className="font-medium">{m.qtySold} sold</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {stockWithoutInvoice.length > 0 && (
          <div className="mb-6 bg-amber-50 rounded-xl border border-amber-200 p-4">
            <h3 className="font-semibold text-amber-900 mb-2">Stock reduced without invoice (last 30 days)</h3>
            <ul className="space-y-1 text-sm">
              {stockWithoutInvoice.map((s) => (
                <li key={s.productId} className="flex justify-between items-center">
                  <span>{s.name}</span>
                  <span className="font-medium text-amber-700">-{s.qtyReduced} units</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
          <table className="w-full">
            <thead className="bg-slate-50 border-b border-slate-200">
              <tr>
                <th className="text-left px-4 py-3 font-medium text-slate-600">Product</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600">Current Stock</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600">Unit</th>
                <th className="text-left px-4 py-3 font-medium text-slate-600">Adjustment</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr
                  key={p.id}
                  className={`border-b border-slate-100 hover:bg-slate-50 ${
                    p.trackStock !== false && (p.stock ?? 0) < threshold(p) ? "bg-amber-50/50" : ""
                  }`}
                >
                  <td className="px-4 py-3 font-medium text-slate-800">{p.name}</td>
                  <td className="px-4 py-3">
                    {p.trackStock !== false ? (
                      <span
                        className={
                          (p.stock ?? 0) < threshold(p) ? "text-amber-600 font-medium" : "text-slate-600"
                        }
                      >
                        {p.stock ?? 0} {p.unit}
                      </span>
                    ) : (
                      <span className="text-slate-400">-</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{p.unit}</td>
                  <td className="px-4 py-3">
                    {p.trackStock !== false ? (
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            value={deltas[p.id] ?? ""}
                            onChange={(e) => {
                              setDeltas((prev) => ({ ...prev, [p.id]: e.target.value }));
                            }}
                            placeholder="+/- qty"
                            className="w-24 px-2 py-1 rounded border border-slate-200 text-sm"
                          />
                          <input
                            type="text"
                            value={reasons[p.id] ?? ""}
                            onChange={(e) => {
                              setReasons((prev) => ({ ...prev, [p.id]: e.target.value }));
                            }}
                            placeholder="Reason (optional)"
                            className="flex-1 min-w-0 px-2 py-1 rounded border border-slate-200 text-sm"
                          />
                          <button
                            onClick={() => adjustStock(p.id)}
                            disabled={!deltas[p.id] || parseInt(deltas[p.id], 10) === 0}
                            className="px-3 py-1 rounded bg-brand-600 text-white text-sm hover:bg-brand-500 disabled:opacity-50"
                          >
                            Apply
                          </button>
                        </div>
                      </div>
                    ) : (
                      <span className="text-slate-400 text-sm">No stock tracking</span>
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
