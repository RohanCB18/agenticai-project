import type { LanguageModelV4, LanguageModelV4GenerateResult } from "@ai-sdk/provider";
import { formatINR, rupeesToPaise } from "@munshi/db";
import { type ModelMessage, simulateStreamingMiddleware, wrapLanguageModel } from "ai";
import { amountInWords, yesToQuestion } from "./amounts";
import { normalise } from "./match";
import type { KhataStore } from "./store";

// "Sharma Traders ko ₹5,762.40 pay karun?" "haan". What to do next is certain, so code does it and
// no model is asked. Live, 23 Dec 2026, the model copied an old "yahan payment ka tool nahi hai" from
// the chat while holding the tool; replayed, it asked the same question again five times out of six.
// The owner still approves the payment itself with the button.

/** Words for paying in Munshi's question. */
const PAY = /\b(pay|payment|bhej\w*|bhugtan|chuka\w*|paisa|paise|transfer|send|kalisi?\w*|kodl\w*|anupp\w*)\b|पे\b|पेमेंट|भुगतान|भेज|चुका|ಪೇ|ಪಾವತಿ|ಕಳುಹಿಸ|ಕಳಿಸ|செலுத்த|அனுப்ப|পেমেন্ট|পাঠা/iu;

type Dues = { status?: unknown; supplier?: unknown; paid?: unknown; total?: unknown; totalDue?: unknown; payableNow?: unknown; ownerAsked?: unknown };

/** What Munshi's last question was about: an order it had just placed, or dues it had just looked up. */
function askedAbout(messages: ModelMessage[]): { supplier: string; amount: number | null; ownerAsked: number | null } | null {
  let owner = messages.length - 1;
  while (owner >= 0 && messages[owner]!.role !== "user") owner--;
  let start = owner - 1;
  while (start >= 0 && messages[start]!.role !== "user") start--;
  const results = messages.slice(Math.max(start, 0), Math.max(owner, 0)).flatMap((m) => (m.role === "tool" ? m.content : [])).filter((p) => p.type === "tool-result" && p.toolName !== "handOff");
  const last = results.at(-1);
  if (last?.type !== "tool-result" || last.output.type !== "json") return null;
  const value = last.output.value as Dues | null;
  if (typeof value?.supplier !== "string") return null;
  const rupees = (v: unknown) => (typeof v === "string" ? amountInWords(v) : null);
  if (last.toolName === "placeSupplierOrder" && value.status === "ordered" && value.paid === false) return { supplier: value.supplier, amount: rupees(value.total), ownerAsked: null };
  if (last.toolName === "supplierDues" && value.status === "dues") {
    const ownerAsked = rupees(value.ownerAsked);
    return { supplier: value.supplier, amount: ownerAsked ?? rupees(value.payableNow ?? value.totalDue), ownerAsked };
  }
  return null;
}

/**
 * The supplier payment the owner has just said yes to, when there is no doubt about it: Munshi asked
 * about paying, the answer is a short yes, the account is one the owner confirmed, and the amount is
 * an unpaid order, everything due, or what the owner asked for. Null leaves the message to the model.
 */
export async function agreedPayment(store: KhataStore, messages: ModelMessage[]): Promise<{ supplierName: string; amount: number } | null> {
  if (messages.at(-1)?.role !== "user") return null;
  const yes = yesToQuestion(messages);
  if (!yes || !PAY.test(yes.question)) return null;
  const about = askedAbout(messages);
  const amount = yes.amount ?? about?.amount;
  if (!about || !amount) return null;
  const supplier = (await store.listSuppliers()).find((s) => [s.name, ...s.aliases].some((name) => normalise(name) === normalise(about.supplier)));
  if (!supplier?.account || !supplier.verified) return null;
  const paise = rupeesToPaise(amount);
  const orders = await store.unpaidSupplierOrders(supplier.name);
  const due = orders.reduce((sum, o) => sum + o.totalPaise, 0);
  const owed = paise === due || orders.some((o) => o.totalPaise === paise) || (about.ownerAsked !== null && formatINR(rupeesToPaise(about.ownerAsked)) === formatINR(paise));
  return owed ? { supplierName: supplier.name, amount } : null;
}

/**
 * True when the owner's button has just placed an order or made a payment. All that is left is to say
 * so: given its tools, the model once also added the order's goods to stock, which the delivery does.
 */
export function onlyToReport(messages: ModelMessage[]): boolean {
  const last = messages.at(-1);
  if (last?.role !== "tool") return false;
  return last.content.some(
    (part) =>
      part.type === "tool-result" &&
      part.output.type === "json" &&
      (part.toolName === "paySupplier" || (part.toolName === "placeSupplierOrder" && (part.output.value as { status?: unknown } | null)?.status === "ordered")),
  );
}

/** Stands in for the model on a step where code already knows the tool call to make. */
export function makesCall(model: LanguageModelV4, toolName: string, input: object): LanguageModelV4 {
  const doGenerate = async (): Promise<LanguageModelV4GenerateResult> => ({
    content: [{ type: "tool-call", toolCallId: `call_${crypto.randomUUID()}`, toolName, input: JSON.stringify(input) }],
    finishReason: { unified: "tool-calls", raw: undefined },
    usage: { inputTokens: { total: 0, noCache: 0, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 0, text: 0, reasoning: undefined } },
    warnings: [],
  });
  return wrapLanguageModel({ model: { ...base(model), doGenerate, doStream: model.doStream.bind(model) }, middleware: simulateStreamingMiddleware() });
}

const base = (model: LanguageModelV4) => ({ specificationVersion: "v4" as const, provider: model.provider, modelId: model.modelId, supportedUrls: model.supportedUrls });
