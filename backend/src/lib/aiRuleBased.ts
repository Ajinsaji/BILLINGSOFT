/**
 * Rule-based fallback when LLM is unavailable or fails.
 * Handles common queries using structured context.
 */

export interface AIContextData {
  outletName?: string;
  outletCount?: number;
  outlets?: { name: string; address?: string | null }[];
  todaySales?: number;
  pendingInvoices?: number;
  paidInvoices?: number;
  overdueInvoices?: number;
  productCount?: number;
  customerCount?: number;
  revenue7d?: number;
  taxTotal7d?: number;
  cgst?: number;
  sgst?: number;
  igst?: number;
  faults?: { summary: string; explanation: string }[];
  staff?: { name: string; count: number; total: number }[];
  lowStock?: { name: string; qty: number; thresh: number }[];
  outletComparison?: { name: string; sales: number }[];
  products?: { name: string; price: number; stock?: number }[];
}

export interface RuleBasedResponse {
  text: string;
  suggestedAction?: { type: string; payload: Record<string, unknown> };
}

const fmt = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);

export function ruleBasedResponse(message: string, data: AIContextData): RuleBasedResponse {
  const m = message.toLowerCase().trim();

  // Sales / Revenue / Today
  if (
    m.includes("today") ||
    m.includes("sales") ||
    m.includes("revenue") ||
    m.includes("revanue") ||
    m.includes("todays")
  ) {
    if (data.todaySales !== undefined) {
      return {
        text: `Today's sales for ${data.outletName ?? "your outlet"}: ${fmt(data.todaySales)}`,
      };
    }
    if (data.revenue7d !== undefined) {
      return {
        text: `Revenue in the last 7 days: ${fmt(data.revenue7d)}`,
      };
    }
  }

  // Pending invoices
  if (m.includes("pending") || m.includes("unpaid")) {
    return {
      text: `You have ${data.pendingInvoices ?? 0} pending invoice(s).`,
    };
  }

  // Paid invoices
  if (m.includes("paid") && (m.includes("invoice") || m.includes("count"))) {
    return {
      text: `You have ${data.paidInvoices ?? 0} paid invoice(s).`,
    };
  }

  // Overdue
  if (m.includes("overdue")) {
    return {
      text: `You have ${data.overdueInvoices ?? 0} overdue invoice(s). Check the Invoices page to follow up.`,
    };
  }

  // GST / Tax
  if (m.includes("gst") || m.includes("tax")) {
    if (data.taxTotal7d !== undefined) {
      return {
        text: `GST collected (last 7 days): ${fmt(data.taxTotal7d)} (CGST: ${fmt(data.cgst ?? 0)}, SGST: ${fmt(data.sgst ?? 0)}, IGST: ${fmt(data.igst ?? 0)}). Total revenue: ${fmt(data.revenue7d ?? 0)}.`,
      };
    }
  }

  // Faults
  if (m.includes("fault") || m.includes("error") || m.includes("issue") || m.includes("problem")) {
    if (data.faults && data.faults.length > 0) {
      const list = data.faults
        .slice(0, 5)
        .map((f) => `• ${f.summary} ${f.explanation}`)
        .join("\n");
      return {
        text: `Found ${data.faults.length} fault(s):\n\n${list}\n\nGo to Fault Detection for details.`,
      };
    }
    return { text: "No faults detected in the last 7 days." };
  }

  // Staff performance
  if (m.includes("staff") || m.includes("performance") || m.includes("who sold")) {
    if (data.staff && data.staff.length > 0) {
      const list = data.staff
        .map((s) => `• ${s.name}: ${s.count} invoices, ${fmt(s.total)}`)
        .join("\n");
      return {
        text: `Staff performance (last 30 days):\n\n${list}`,
      };
    }
    return { text: "No staff data available for the last 30 days." };
  }

  // Low stock / Inventory
  if (m.includes("stock") || m.includes("inventory") || m.includes("low")) {
    if (data.lowStock && data.lowStock.length > 0) {
      const list = data.lowStock.map((s) => `• ${s.name}: ${s.qty} units (threshold ${s.thresh})`).join("\n");
      return {
        text: `Low stock items (${data.lowStock.length}):\n\n${list}\n\nTotal products: ${data.productCount ?? 0}. Check Inventory for adjustments.`,
      };
    }
    return {
      text: `No low stock alerts. You have ${data.productCount ?? 0} product(s) in your catalog.`,
    };
  }

  // Outlets - count, list, details
  if (m.includes("outlet")) {
    const count = data.outletCount ?? data.outlets?.length ?? data.outletComparison?.length ?? 0;
    if (m.includes("how many") || m.includes("number of") || m.includes("count") || m === "outlets") {
      if (data.outlets && data.outlets.length > 0) {
        const list = data.outlets.map((o) => `• ${o.name}${o.address ? ` – ${o.address}` : ""}`).join("\n");
        return { text: `You have ${count} outlet(s):\n\n${list}` };
      }
      return { text: `You have ${count} outlet(s).` };
    }
    if (m.includes("detail") || m.includes("list") || m.includes("all")) {
      if (data.outlets && data.outlets.length > 0) {
        const list = data.outlets.map((o) => `• ${o.name}${o.address ? `\n  Address: ${o.address}` : ""}`).join("\n\n");
        return { text: `Outlet details:\n\n${list}` };
      }
    }
    if (data.outletComparison && data.outletComparison.length > 0) {
      const list = data.outletComparison.map((o) => `• ${o.name}: ${fmt(o.sales)}`).join("\n");
      return { text: `Today's sales by outlet:\n\n${list}` };
    }
    if (count > 0) {
      return { text: `You have ${count} outlet(s). Ask "outlet details" for the full list.` };
    }
  }

  // Product lookup by name (e.g. "kunafa price", "price of milk", "product X")
  if (data.products && data.products.length > 0) {
    const searchTerm = m
      .replace(/\b(price|cost|rate|of|the|a|an)\b/gi, "")
      .replace(/\b(product|item)\b/gi, "")
      .trim();
    if (searchTerm.length >= 2) {
      const matches = data.products.filter((p) =>
        p.name.toLowerCase().includes(searchTerm)
      );
      if (matches.length === 1) {
        const p = matches[0];
        const stockInfo = p.stock !== undefined ? ` Stock: ${p.stock} units.` : "";
        return { text: `${p.name}: ${fmt(p.price)}${stockInfo}` };
      }
      if (matches.length > 1) {
        const list = matches.map((p) => `• ${p.name}: ${fmt(p.price)}${p.stock !== undefined ? ` (stock: ${p.stock})` : ""}`).join("\n");
        return { text: `Found ${matches.length} matching products:\n\n${list}` };
      }
    }
  }

  // All products list
  if ((m.includes("product") && (m.includes("list") || m.includes("all"))) || m === "products") {
    if (data.products && data.products.length > 0) {
      const list = data.products.slice(0, 20).map((p) => `• ${p.name}: ${fmt(p.price)}${p.stock !== undefined ? ` (${p.stock} in stock)` : ""}`).join("\n");
      const more = (data.productCount ?? 0) > 20 ? `\n... and ${(data.productCount ?? 0) - 20} more.` : "";
      return { text: `Products:\n\n${list}${more}` };
    }
    return { text: `You have ${data.productCount ?? 0} product(s).` };
  }

  // Products count
  if (m.includes("product") && (m.includes("how many") || m.includes("count") || m.includes("number"))) {
    return { text: `You have ${data.productCount ?? 0} product(s).` };
  }

  // Customers count
  if (m.includes("customer") && (m.includes("how many") || m.includes("count") || m.includes("number"))) {
    return { text: `You have ${data.customerCount ?? 0} customer(s).` };
  }

  // Full business summary / dashboard
  if (m.includes("summary") || m.includes("overview") || m.includes("dashboard") || m.includes("everything")) {
    const lines: string[] = [];
    if (data.outletName) lines.push(`Current outlet: ${data.outletName}`);
    if (data.todaySales !== undefined) lines.push(`Today's sales: ${fmt(data.todaySales)}`);
    if (data.pendingInvoices !== undefined) lines.push(`Pending invoices: ${data.pendingInvoices}`);
    if (data.paidInvoices !== undefined) lines.push(`Paid invoices: ${data.paidInvoices}`);
    if (data.overdueInvoices !== undefined) lines.push(`Overdue invoices: ${data.overdueInvoices}`);
    if (data.productCount !== undefined) lines.push(`Products: ${data.productCount}`);
    if (data.customerCount !== undefined) lines.push(`Customers: ${data.customerCount}`);
    if (data.outletCount !== undefined) lines.push(`Outlets: ${data.outletCount}`);
    if (data.revenue7d !== undefined) lines.push(`Revenue (7 days): ${fmt(data.revenue7d)}`);
    if (data.lowStock && data.lowStock.length > 0) {
      lines.push(`\nLow stock (${data.lowStock.length}): ${data.lowStock.map((s) => s.name).join(", ")}`);
    }
    if (data.faults && data.faults.length > 0) {
      lines.push(`\nFaults: ${data.faults.length} detected`);
    }
    return { text: lines.length > 0 ? lines.join("\n") : "No summary data available." };
  }

  // Help / What can you do
  if (
    m.includes("help") ||
    (m.includes("what can") && !m.includes("outlet") && !m.includes("product") && !m.includes("customer")) ||
    m === "?" ||
    m === "hi" ||
    m === "hello"
  ) {
    return {
      text: `I can help with:\n\n• Product price – "Kunafa price", "Price of X"\n• Product list – "All products", "Product list"\n• Sales & revenue – "Today's sales"\n• GST – "Show GST"\n• Invoices – "Pending invoices"\n• Outlets – "Outlet details"\n• Stock – "Low stock?"\n• Summary – "Business summary"\n\n(Using rule-based mode. Add OPENAI_API_KEY for full AI.)`,
    };
  }

  // Default - try product search one more time for short queries
  if (data.products && data.products.length > 0 && m.length >= 2 && m.length <= 50) {
    const matches = data.products.filter((p) => p.name.toLowerCase().includes(m));
    if (matches.length === 1) {
      const p = matches[0];
      return { text: `${p.name}: ${fmt(p.price)}${p.stock !== undefined ? ` (Stock: ${p.stock})` : ""}` };
    }
    if (matches.length > 1) {
      const list = matches.slice(0, 5).map((p) => `• ${p.name}: ${fmt(p.price)}`).join("\n");
      return { text: `Found:\n${list}` };
    }
  }

  return {
    text: `Try: "Kunafa price", "All products", "Today's sales", "Business summary", or "Help" for options.`,
  };
}
