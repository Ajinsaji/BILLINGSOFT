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
  phone?: string | null;
  email?: string | null;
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
  const [customerQuery, setCustomerQuery] = useState("");
  const [showCustomerSuggestions, setShowCustomerSuggestions] = useState(false);
  const [newCustomerForm, setNewCustomerForm] = useState<{
    name: string;
    phone: string;
    email: string;
  } | null>(null);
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

  const selectedCustomer = customerId ? customers.find((c) => c.id === customerId) : null;
  const customerSuggestions = customerQuery.trim()
    ? customers.filter((c) => {
        const q = customerQuery.trim().toLowerCase();
        const name = c.name.toLowerCase();
        const phone = (c.phone ?? "").toLowerCase();
        const email = (c.email ?? "").toLowerCase();
        return name.includes(q) || phone.includes(q) || email.includes(q);
      })
    : [];
  const canAddNewCustomer =
    newCustomerForm ||
    (customerQuery.trim().length > 0 && !customerSuggestions.some((c) => c.name.toLowerCase() === customerQuery.trim().toLowerCase()));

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

  const createCustomer = async (name: string, phone: string, email: string) => {
    const res = await fetchWithAuth("/api/customers", {
      method: "POST",
      headers: { ...getHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), phone: phone.trim() || undefined, email: email.trim() || undefined }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to create customer");
    setCustomers((prev) => [...prev, { id: data.id, name: data.name, phone: data.phone, email: data.email }]);
    setCustomerId(data.id);
    setCustomerQuery(data.name);
    setNewCustomerForm(null);
    setShowCustomerSuggestions(false);
  };

  const createInvoice = async () => {
    if (cart.length === 0) return;
    setLoading(true);
    setSuccess(null);
    try {
      const res = await fetchWithAuth("/api/invoices", {
        method: "POST",
        headers: { ...getHeaders(), "Content-Type": "application/json" },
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
      setCustomerQuery("");
      setNewCustomerForm(null);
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
              {/* Customer: autocomplete with suggestions from already-billed customers */}
              <div className="mb-3">
                <label className="block text-sm font-medium text-slate-600 mb-1">Customer</label>
                {selectedCustomer ? (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                    <div className="flex justify-between items-start gap-2">
                      <div>
                        <p className="font-medium text-slate-800">{selectedCustomer.name}</p>
                        {(selectedCustomer.phone || selectedCustomer.email) && (
                          <p className="text-xs text-slate-500 mt-0.5">
                            {[selectedCustomer.phone, selectedCustomer.email].filter(Boolean).join(" · ")}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomerId("");
                          setCustomerQuery("");
                          setShowCustomerSuggestions(true);
                        }}
                        className="text-slate-500 hover:text-slate-700 text-sm"
                      >
                        Change
                      </button>
                    </div>
                  </div>
                ) : newCustomerForm ? (
                  <div className="rounded-lg border border-brand-200 bg-brand-50/50 p-3 space-y-2">
                    <p className="text-sm font-medium text-slate-700">New customer</p>
                    <input
                      type="text"
                      value={newCustomerForm.name}
                      onChange={(e) => setNewCustomerForm((f) => f && { ...f, name: e.target.value })}
                      placeholder="Name"
                      className="w-full px-2 py-1.5 rounded border border-slate-200 text-sm"
                    />
                    <input
                      type="text"
                      value={newCustomerForm.phone}
                      onChange={(e) => setNewCustomerForm((f) => f && { ...f, phone: e.target.value })}
                      placeholder="Phone"
                      className="w-full px-2 py-1.5 rounded border border-slate-200 text-sm"
                    />
                    <input
                      type="email"
                      value={newCustomerForm.email}
                      onChange={(e) => setNewCustomerForm((f) => f && { ...f, email: e.target.value })}
                      placeholder="Email"
                      className="w-full px-2 py-1.5 rounded border border-slate-200 text-sm"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          createCustomer(newCustomerForm.name, newCustomerForm.phone, newCustomerForm.email).catch((e) =>
                            alert(e instanceof Error ? e.message : "Failed")
                          );
                        }}
                        className="px-3 py-1.5 rounded bg-brand-600 text-white text-sm font-medium hover:bg-brand-500"
                      >
                        Add customer
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewCustomerForm(null)}
                        className="px-3 py-1.5 rounded border border-slate-200 text-sm hover:bg-slate-100"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="relative">
                    <input
                      type="text"
                      value={customerQuery}
                      onChange={(e) => {
                        setCustomerQuery(e.target.value);
                        setShowCustomerSuggestions(true);
                        if (!e.target.value) setCustomerId("");
                      }}
                      onFocus={() => setShowCustomerSuggestions(true)}
                      onBlur={() => setTimeout(() => setShowCustomerSuggestions(false), 180)}
                      placeholder="Type customer name, phone or email (suggestions from billed customers)..."
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm"
                    />
                    {showCustomerSuggestions && (customerSuggestions.length > 0 || canAddNewCustomer) && (
                      <ul className="absolute z-10 w-full mt-1 py-1 bg-white border border-slate-200 rounded-lg shadow-lg max-h-48 overflow-y-auto">
                        {!customerQuery.trim() && (
                          <li
                            className="px-3 py-2 text-sm text-slate-500 hover:bg-slate-100 cursor-pointer"
                            onMouseDown={() => {
                              setCustomerId("");
                              setCustomerQuery("");
                              setShowCustomerSuggestions(false);
                            }}
                          >
                            Walk-in customer
                          </li>
                        )}
                        {customerSuggestions.map((c) => (
                          <li
                            key={c.id}
                            className="px-3 py-2 text-sm hover:bg-brand-50 cursor-pointer flex justify-between items-center"
                            onMouseDown={() => {
                              setCustomerId(c.id);
                              setCustomerQuery(c.name);
                              setShowCustomerSuggestions(false);
                            }}
                          >
                            <span className="font-medium text-slate-800">{c.name}</span>
                            {(c.phone || c.email) && (
                              <span className="text-xs text-slate-500 truncate max-w-[120px]">
                                {c.phone || c.email}
                              </span>
                            )}
                          </li>
                        ))}
                        {canAddNewCustomer && customerQuery.trim() && (
                          <li
                            className="px-3 py-2 text-sm text-brand-600 hover:bg-brand-50 cursor-pointer border-t border-slate-100"
                            onMouseDown={() => {
                              setNewCustomerForm({
                                name: customerQuery.trim(),
                                phone: "",
                                email: "",
                              });
                              setShowCustomerSuggestions(false);
                            }}
                          >
                            ➕ Add new customer: &quot;{customerQuery.trim()}&quot;
                          </li>
                        )}
                      </ul>
                    )}
                  </div>
                )}
              </div>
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
