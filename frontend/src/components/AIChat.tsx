import { useState, useRef, useEffect } from "react";
import { useAuth } from "../hooks/useAuth";
import { fetchWithAuth } from "../lib/api";

interface Message {
  role: "user" | "assistant";
  content: string;
}

interface SuggestedAction {
  type: string;
  payload: Record<string, unknown>;
}

export default function AIChat() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [pendingAction, setPendingAction] = useState<SuggestedAction | null>(null);
  const [executing, setExecuting] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const { getHeaders } = useAuth();

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const sendMessage = async () => {
    const text = input.trim();
    if (!text || loading) return;
    setInput("");
    setMessages((m) => [...m, { role: "user", content: text }]);
    setLoading(true);
    setPendingAction(null);
    try {
      const history = messages.map((x) => ({ role: x.role, content: x.content }));
      const res = await fetchWithAuth("/api/ai/chat", {
        method: "POST",
        headers: getHeaders(),
        body: JSON.stringify({ message: text, history }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setMessages((m) => [...m, { role: "assistant", content: data.text }]);
      if (data.suggestedAction) {
        setPendingAction(data.suggestedAction);
      }
    } catch (err) {
      setMessages((m) => [
        ...m,
        { role: "assistant", content: `Error: ${err instanceof Error ? err.message : "Something went wrong"}` },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const executeAction = async () => {
    if (!pendingAction || executing) return;
    setExecuting(true);
    try {
      const res = await fetchWithAuth("/api/ai/execute-action", {
        method: "POST",
        headers: getHeaders(),
        body: JSON.stringify({
          actionType: pendingAction.type,
          payload: pendingAction.payload,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      setMessages((m) => [
        ...m,
        {
          role: "assistant",
          content: `Done! ${data.invoice ? `Invoice ${data.invoice.invoiceNo} created.` : data.payment ? `Payment of ₹${data.payment.amount} recorded.` : data.stock ? `Stock updated for ${data.stock.productName}.` : "Action completed."}`,
        },
      ]);
      setPendingAction(null);
    } catch (err) {
      setMessages((m) => [
        ...m,
        { role: "assistant", content: `Error: ${err instanceof Error ? err.message : "Action failed"}` },
      ]);
    } finally {
      setExecuting(false);
    }
  };

  const formatAction = (a: SuggestedAction) => {
    if (a.type === "CREATE_INVOICE") {
      const items = (a.payload.items as { productName?: string; productId?: string; quantity: number }[]) || [];
      return `Create invoice: ${items.map((i) => `${i.quantity}x ${i.productName ?? i.productId}`).join(", ")}`;
    }
    if (a.type === "ADD_PAYMENT") return `Add payment of ₹${a.payload.amount} to invoice ${a.payload.invoiceNo ?? a.payload.invoiceId}`;
    if (a.type === "STOCK_ADJUSTMENT") return `Adjust stock: ${a.payload.productName ?? a.payload.productId} by ${a.payload.quantity}`;
    return JSON.stringify(a.payload);
  };

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="fixed bottom-6 right-6 z-40 w-14 h-14 rounded-full bg-brand-600 text-white shadow-lg hover:bg-brand-500 flex items-center justify-center text-2xl"
        title="AI Assistant"
      >
        🤖
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-black/30" onClick={() => setOpen(false)} />
          <div className="relative w-full max-w-md bg-white shadow-xl flex flex-col">
            <div className="flex items-center justify-between p-4 border-b border-slate-200">
              <h2 className="font-semibold text-slate-800">BetaMind AI Assistant</h2>
              <button
                onClick={() => setOpen(false)}
                className="text-slate-500 hover:text-slate-700 text-xl leading-none"
              >
                ×
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-4 min-h-[300px] max-h-[calc(100vh-280px)]">
              {messages.length === 0 && (
                <p className="text-sm text-slate-500">
                  Ask about sales, revenue, GST, faults, inventory, staff performance. Try: &quot;What are today&apos;s sales?&quot; or &quot;Create invoice for 2x Product A&quot;
                </p>
              )}
              {messages.map((m, i) => (
                <div
                  key={i}
                  className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[85%] px-4 py-2 rounded-xl ${
                      m.role === "user"
                        ? "bg-brand-600 text-white"
                        : "bg-slate-100 text-slate-800"
                    }`}
                  >
                    <p className="text-sm whitespace-pre-wrap">{m.content}</p>
                  </div>
                </div>
              ))}
              {loading && (
                <div className="flex justify-start">
                  <div className="px-4 py-2 rounded-xl bg-slate-100 text-slate-500 text-sm">
                    Thinking...
                  </div>
                </div>
              )}
              {pendingAction && (
                <div className="p-3 rounded-lg border border-amber-200 bg-amber-50">
                  <p className="text-sm font-medium text-amber-900 mb-2">Suggested action:</p>
                  <p className="text-sm text-amber-800 mb-3">{formatAction(pendingAction)}</p>
                  <div className="flex gap-2">
                    <button
                      onClick={executeAction}
                      disabled={executing}
                      className="px-3 py-1.5 rounded-lg bg-brand-600 text-white text-sm font-medium disabled:opacity-50"
                    >
                      {executing ? "Executing..." : "Confirm"}
                    </button>
                    <button
                      onClick={() => setPendingAction(null)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 text-sm"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              className="p-4 border-t border-slate-200"
            >
              <div className="flex gap-2">
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask anything..."
                  className="flex-1 px-4 py-2 rounded-lg border border-slate-200 text-sm"
                  disabled={loading}
                />
                <button
                  type="submit"
                  disabled={loading || !input.trim()}
                  className="px-4 py-2 rounded-lg bg-brand-600 text-white text-sm font-medium disabled:opacity-50"
                >
                  Send
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
