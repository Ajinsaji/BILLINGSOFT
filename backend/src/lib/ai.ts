import OpenAI from "openai";
import { buildAIContext } from "./aiContext.js";

const client = process.env.OPENAI_API_KEY
  ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  : null;

const SYSTEM_PROMPT = `You are BetaMind AI Assistant, a helpful assistant for an Indian multi-outlet billing and business intelligence app. You help users with:
- Sales, revenue & GST queries
- Invoice creation (you suggest actions; user must confirm)
- Fault explanation & resolution guidance
- Inventory & cash-flow insights
- Staff & outlet performance analysis

Rules:
1. Always answer in clear, concise language.
2. Use Indian Rupee format (₹X,XXX) for money.
3. When suggesting actions (create invoice, add payment, adjust stock), output a JSON block: {"action":{"type":"CREATE_INVOICE","payload":{...}}} - the user will confirm before execution.
4. For CREATE_INVOICE: payload needs customerId (or customer name to look up), items: [{productId or productName, quantity}]. Use IDs from context when possible.
5. Be proactive: suggest next steps, flag risks (low stock, overdue invoices, faults).
6. If you don't have data for a question, say so and suggest where to find it.`;

export interface ChatResponse {
  text: string;
  suggestedAction?: { type: string; payload: Record<string, unknown> };
}

export async function chat(
  userMessage: string,
  context: string,
  history: { role: "user" | "assistant"; content: string }[] = []
): Promise<ChatResponse> {
  if (!client) {
    throw new Error("LLM not configured");
  }

  const contextBlock = `Current business data:\n${context}`;
  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: "system", content: SYSTEM_PROMPT + "\n\n" + contextBlock },
    ...history.slice(-10).map((h) => ({ role: h.role, content: h.content })),
    { role: "user", content: userMessage },
  ];

  const completion = await client.chat.completions.create({
    model: process.env.OPENAI_MODEL || "gpt-4o-mini",
    messages,
    temperature: 0.4,
    max_tokens: 1024,
  });

  const content = completion.choices[0]?.message?.content?.trim() ?? "I couldn't generate a response.";
  const { action, cleanContent } = extractAction(content);
  const text = cleanContent;
  const suggestedAction = action;

  return { text, suggestedAction };
}

function extractAction(content: string): {
  action?: { type: string; payload: Record<string, unknown> };
  cleanContent: string;
} {
  const start = content.indexOf('{"action"');
  if (start === -1) return { cleanContent: content };
  let depth = 0;
  let end = -1;
  for (let i = start; i < content.length; i++) {
    if (content[i] === "{") depth++;
    else if (content[i] === "}") {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  if (end === -1) return { cleanContent: content };
  try {
    const parsed = JSON.parse(content.slice(start, end + 1));
    const action = parsed.action;
    const cleanContent = (content.slice(0, start) + content.slice(end + 1)).trim();
    return { action, cleanContent };
  } catch {
    return { cleanContent: content };
  }
}

export { buildAIContext };
