import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import Layout from "../components/Layout";
import { useAuth } from "../hooks/useAuth";
import { fetchWithAuth } from "../lib/api";

interface Product {
  id: string;
  name: string;
  price: string;
  taxSlab?: number;
  stock?: number;
  barcode?: string | null;
}

interface Customer {
  id: string;
  name: string;
}

interface CartItem {
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  taxSlab: number;
  total: number;
}

export default function Billing() {
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [customerId, setCustomerId] = useState("");
  const [discount, setDiscount] = useState(0);
  const [surcharge, setSurcharge] = useState(0);
  const [dueDate, setDueDate] = useState("");
  const [isInterState, setIsInterState] = useState(false);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [createdInvoiceId, setCreatedInvoiceId] = useState<string | null>(null);
  const [barcodeInput, setBarcodeInput] = useState("");
  const [productSearch, setProductSearch] = useState("");
  const { getHeaders } = useAuth();

  const filteredProducts = productSearch.trim()
    ? products.filter((p) => p.name.toLowerCase().includes(productSearch.toLowerCase()))
    : products;

  useEffect(() => {
    Promise.all([
      fetchWithAuth("/api/products", { headers: getHeaders() }).then((r) => r.ok ? r.json() : []),
      fetchWithAuth("/api/customers", { headers: getHeaders() }).then((r) => r.ok ? r.json() : []),
    ]).then(([prods, custs]) => {
      setProducts(Array.isArray(prods) ? prods : []);
      setCustomers(Array.isArray(custs) ? custs : []);
    }).catch(() => {});
  }, []);

  const calcItemTotal = (qty: number, unitPrice: number, taxSlab: number) => {
    const subtotal = qty * unitPrice;
    const tax = subtotal * (taxSlab / 100);
    return subtotal + tax;
  };

  const addToCartByBarcode = async () => {
    const code = barcodeInput.trim();
    if (!code) return;
    try {
      const res = await fetchWithAuth(`/api/products/by-barcode/${encodeURIComponent(code)}`, { headers: getHeaders() });
      const p = await res.json();
      if (res.ok) {
        addToCart(p);
        setBarcodeInput("");
        return;
      }
      const byName = products.find((p) => p.name.toLowerCase() === code.toLowerCase())
        ?? products.find((p) => p.name.toLowerCase().includes(code.toLowerCase()));
      if (byName) {
        addToCart(byName);
        setBarcodeInput("");
      } else {
        alert("Product not found. Scan barcode or type product name.");
      }
    } catch {
      const byName = products.find((p) => p.name.toLowerCase() === code.toLowerCase())
        ?? products.find((p) => p.name.toLowerCase().includes(code.toLowerCase()));
      if (byName) {
        addToCart(byName);
        setBarcodeInput("");
      } else {
        alert("Product not found. Scan barcode or type product name.");
      }
    }
  };

  const addToCart = (p: Product) => {
    const existing = cart.find((c) => c.productId === p.id);
    const price = parseFloat(p.price);
    const slab = p.taxSlab ?? 0;
    if (existing) {
      const qty = existing.quantity + 1;
      setCart(cart.map((c) => c.productId === p.id ? { ...c, quantity: qty, total: calcItemTotal(qty, c.unitPrice, c.taxSlab) } : c));
    } else {
      setCart([...cart, { productId: p.id, name: p.name, quantity: 1, unitPrice: price, taxSlab: slab, total: calcItemTotal(1, price, slab) }]);
    }
  };

  const updateQty = (productId: string, qty: number) => {
    if (qty < 1) {
      setCart(cart.filter((c) => c.productId !== productId));
      return;
    }
    setCart(cart.map((c) => c.productId === productId ? { ...c, quantity: qty, total: calcItemTotal(qty, c.unitPrice, c.taxSlab) } : c));
  };

  const subtotal = cart.reduce((s, c) => s + c.total, 0);
  const total = subtotal - discount + surcharge;

  const createInvoice = async () => {
    if (cart.length === 0) return;
    setLoading(true);
    setSuccess(null);
    try {
      const res = await fetchWithAuth("/api/invoices", {
        method: "POST",
        headers: getHeaders(),
        body: JSON.stringify({
          customerId: customerId || undefined,
          items: cart.map((c) => ({ productId: c.productId, quantity: c.quantity })),
          discount,
          surcharge,
          dueDate: dueDate || undefined,
          isInterState,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create invoice");
      setSuccess(`Invoice ${data.invoiceNo} created!`);
      setCreatedInvoiceId(data.id);
      setCart([]);
      setCustomerId("");
      setDiscount(0);
      setSurcharge(0);
      setDueDate("");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to create invoice";
      alert(msg.includes("Insufficient stock") ? `🛡️ Guard: ${msg}` : msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Layout>
      <div className="p-8">
        <h1 className="text-2xl font-bold text-slate-800 mb-6">New Bill</h1>
        {success && (
          <div className="mb-4 p-4 rounded-lg bg-brand-100 text-brand-800 border border-brand-200 flex justify-between items-center flex-wrap gap-2">
            <span>{success}</span>
            <div className="flex gap-3">
              {createdInvoiceId && (
                <Link to={`/invoices/${createdInvoiceId}`} className="text-brand-700 font-medium hover:underline">
                  View Invoice →
                </Link>
              )}
              <Link to="/invoices" className="text-brand-700 font-medium hover:underline">
                All Invoices
              </Link>
            </div>
          </div>
        )}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4">
              <h2 className="font-semibold text-slate-800 mb-3">Products</h2>
              <div className="flex gap-2 mb-3">
                <input
                  type="text"
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addToCartByBarcode())}
                  placeholder="Scan barcode or type product name, press Enter"
                  className="flex-1 px-3 py-2 rounded-lg border border-slate-200 text-sm"
                />
                <button
                  onClick={addToCartByBarcode}
                  disabled={!barcodeInput.trim()}
                  className="px-4 py-2 rounded-lg bg-slate-200 text-slate-700 font-medium hover:bg-slate-300 disabled:opacity-50"
                >
                  Add
                </button>
              </div>
              <input
                type="text"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                placeholder="Search products by name..."
                className="mb-3 w-full px-3 py-2 rounded-lg border border-slate-200 text-sm"
              />
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-80 overflow-y-auto">
                {filteredProducts.length === 0 ? (
                  <p className="col-span-full py-4 text-slate-500 text-sm">
                    {productSearch.trim() ? "No products match your search." : "No products yet."}
                  </p>
                ) : (
                  filteredProducts.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => addToCart(p)}
                      className="p-3 text-left rounded-lg border border-slate-200 hover:border-brand-500 hover:bg-brand-50 transition-colors"
                    >
                      <p className="font-medium text-slate-800 truncate">{p.name}</p>
                      <p className="text-sm text-slate-500">₹{parseFloat(p.price).toFixed(2)}</p>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
          <div>
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4">
              <h2 className="font-semibold text-slate-800 mb-3">Cart</h2>
              <select
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="w-full mb-3 px-3 py-2 rounded-lg border border-slate-200 text-sm"
              >
                <option value="">Walk-in customer</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              {cart.length === 0 ? (
                <p className="text-slate-500 text-sm py-4">Add products from the list</p>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {cart.map((item) => (
                    <div key={item.productId} className="flex items-center justify-between gap-2 text-sm">
                      <span className="truncate flex-1">{item.name}</span>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => updateQty(item.productId, item.quantity - 1)}
                          className="w-6 h-6 rounded bg-slate-200 hover:bg-slate-300"
                        >−</button>
                        <span className="w-6 text-center">{item.quantity}</span>
                        <button
                          onClick={() => updateQty(item.productId, item.quantity + 1)}
                          className="w-6 h-6 rounded bg-slate-200 hover:bg-slate-300"
                        >+</button>
                      </div>
                      <span className="font-medium">₹{item.total.toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="mt-4 pt-4 border-t space-y-2">
                <div className="flex justify-between text-sm">
                  <span>Subtotal</span>
                  <span>₹{subtotal.toFixed(2)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm">Discount</span>
                  <input
                    type="number"
                    value={discount || ""}
                    onChange={(e) => setDiscount(Number(e.target.value) || 0)}
                    className="flex-1 px-2 py-1 rounded border border-slate-200 text-sm"
                    placeholder="0"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm">Surcharge</span>
                  <input
                    type="number"
                    value={surcharge || ""}
                    onChange={(e) => setSurcharge(Number(e.target.value) || 0)}
                    className="flex-1 px-2 py-1 rounded border border-slate-200 text-sm"
                    placeholder="0"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm">Due date</span>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="flex-1 px-2 py-1 rounded border border-slate-200 text-sm"
                  />
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={isInterState}
                    onChange={(e) => setIsInterState(e.target.checked)}
                  />
                  Inter-state (IGST)
                </label>
                <div className="flex justify-between font-semibold">
                  <span>Total</span>
                  <span>₹{total.toFixed(2)}</span>
                </div>
              </div>
              <button
                onClick={createInvoice}
                disabled={cart.length === 0 || loading}
                className="mt-4 w-full py-3 rounded-lg bg-brand-600 text-white font-semibold hover:bg-brand-500 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loading ? "Creating..." : "Create Invoice"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
}
