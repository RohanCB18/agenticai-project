import type { ModelMessage } from "ai";
import { plainlyHindi } from "./language-choice";

// Conversation threads for channels with no browser to hold the history (WhatsApp, phone).
// The server stores the AI SDK model messages and replays them on each new message.

/** `reason` is what the code worked out for the owner to see, e.g. the amount a link will ask for. */
export type PendingApproval = { approvalId: string; toolCallId: string; toolName: string; input: unknown; reason?: string };

/** Approval requests the owner hasn't answered yet, oldest first. */
export function pendingApprovals(messages: ModelMessage[]): PendingApproval[] {
  const calls = new Map<string, { toolName: string; input: unknown }>();
  const requested: { approvalId: string; toolCallId: string; reason?: string }[] = [];
  const answered = new Set<string>();

  for (const message of messages) {
    if (typeof message.content === "string") continue;
    for (const part of message.content) {
      if (part.type === "tool-call") calls.set(part.toolCallId, { toolName: part.toolName, input: part.input });
      else if (part.type === "tool-approval-request" && !part.isAutomatic) {
        requested.push({ approvalId: part.approvalId, toolCallId: part.toolCallId, ...(part.reason ? { reason: part.reason } : {}) });
      }
      else if (part.type === "tool-approval-response") answered.add(part.approvalId);
    }
  }

  return requested
    .filter((r) => !answered.has(r.approvalId))
    .map((r) => ({ ...r, toolName: calls.get(r.toolCallId)?.toolName ?? "unknown", input: calls.get(r.toolCallId)?.input }));
}

/** The owner's answer to one approval, as the tool message the agent expects next. */
export function approvalResponse(approvalId: string, approved: boolean, reason?: string): ModelMessage {
  return { role: "tool", content: [{ type: "tool-approval-response", approvalId, approved, ...(reason ? { reason } : {}) }] };
}

/**
 * Before a new owner message, closes approvals they moved on from: an unanswered request
 * is denied, so the agent never runs it later and the history stays valid.
 *
 * The denied tool result is written here too. The AI SDK turns an approval answer into a result
 * only when the answer is the last message; with the owner's new message after it, the call was
 * left without a result and every later turn failed ("Tool result is missing for tool call").
 */
export function closePendingApprovals(messages: ModelMessage[]): ModelMessage[] {
  const pending = pendingApprovals(messages);
  if (pending.length === 0) return messages;
  const reason = "The owner sent a new message instead of approving.";
  return [
    ...messages,
    {
      role: "tool",
      content: pending.flatMap((p) => [
        { type: "tool-approval-response" as const, approvalId: p.approvalId, approved: false, reason },
        { type: "tool-result" as const, toolCallId: p.toolCallId, toolName: p.toolName, output: { type: "execution-denied" as const, reason } },
      ]),
    },
  ];
}

/**
 * JSON outputs of one tool in these messages. Read messages rather than `steps[].toolResults`:
 * a tool run right after an approval executes before the first step, so it isn't in `steps`.
 */
export function toolOutputs(messages: ModelMessage[], toolName: string): unknown[] {
  const outputs: unknown[] = [];
  for (const message of messages) {
    if (message.role !== "tool") continue;
    for (const part of message.content) {
      if (part.type === "tool-result" && part.toolName === toolName && part.output.type === "json") outputs.push(part.output.value);
    }
  }
  return outputs;
}

/** A reply that says Munshi has no tool for something. It is told never to speak of tools, so it is always a slip. */
const SAYS_NO_TOOL = /(?:\btools?\b|टूल|ಟೂಲ್|டூல்|টুল)[^.?!।]*(?:\b(?:nahi+n?|not|illa|nei|illai)\b|नहीं|ಇಲ್ಲ|இல்லை|নেই)|\b(?:no|don'?t have|without)\b[^.?!]*\btools?\b/iu;
// Everyday Kannada and Bengali words in English letters, none of them Hindi or English words.
const NOT_HINDI = /\b(?:inda|aagide|agide|sigutte|barutte|athava|moolaka|iga|eega|indu|bandide|diyeche|diyechhe|korben|korbo|korte|hobe|kintu|bolechen|naki|kichu)\b/i;
const HINDI_REPLY = /\b(?:karun|karoon|karein|kare|hai|hain|ka|ko|aur|gaya|gayi)\b/i;

const textIn = (message: ModelMessage) =>
  typeof message.content === "string" ? message.content : message.content.map((part) => (part.type === "text" ? part.text : "")).join(" ");

/** How many of the owner's earlier messages, with what followed each, the model reads. */
const EXCHANGES_READ = 6;

/**
 * The chat as the model should read it. Models copy how earlier replies went more than they follow
 * rules. Live, 23 Dec 2026, one old "yahan payment ka tool nahi hai" was repeated for every later
 * payment, by a desk that had the tool, and a Bengali and a Kannada reply left words of both in Hindi
 * ones. So before the owner's latest message only the recent exchanges are read, without the model's
 * own thinking, and without the ones where it said it had no tool or, unless the owner may still be
 * answering it, mixed languages. An exchange goes whole: with only the reply gone, the owner's old
 * message read as new, and in a replay an old sale was recorded again.
 */
export function withoutOldSlips(messages: ModelMessage[]): ModelMessage[] {
  let latest = messages.length - 1;
  while (latest >= 0 && messages[latest]!.role !== "user") latest--;
  if (latest <= 0) return messages;
  const exchanges: ModelMessage[][] = [];
  for (const message of messages.slice(0, latest)) {
    if (message.role === "user" || exchanges.length === 0) exchanges.push([]);
    exchanges.at(-1)!.push(message);
  }
  const replyIn = (exchange: ModelMessage[]) => exchange.filter((m) => m.role === "assistant").map(textIn).join(" ");
  const kept = exchanges
    .filter((exchange) => !SAYS_NO_TOOL.test(replyIn(exchange)))
    .slice(-EXCHANGES_READ)
    .filter((exchange, i, all) => {
      const reply = replyIn(exchange);
      const asked = exchange[0]!.role === "user" ? textIn(exchange[0]!) : "";
      return i >= all.length - 2 || !NOT_HINDI.test(reply) || !(HINDI_REPLY.test(reply) || plainlyHindi(asked));
    })
    .flat()
    .flatMap((message): ModelMessage[] => {
      if (message.role !== "assistant" || typeof message.content === "string") return [message];
      const content = message.content.filter((part) => part.type !== "reasoning" && !(part.type === "text" && !part.text.trim()));
      return content.length ? [{ ...message, content }] : [];
    });
  return [...kept, ...messages.slice(latest)];
}

const OLD_RESULT = "Earlier result, no longer current. Call the tool again for today's figures.";
// "Call the tool again" is wrong for something that was done. In a replay of 23 Dec 2026, "nahi, baad
// mein" to paying for an order placed the same order again.
const OLD_ACTION = "Settled in an earlier message. Never do it again unless the owner's latest message asks for it.";
const ACTIONS = /^(?:place|pay|record|update|add|correct|set|tag|send|remember|forget)/;

/**
 * Blanks tool results from before the owner's latest message. Balances and stock change between
 * messages (bills, payments, other channels), and in testing the model repeated old figures instead
 * of calling the tool again. Calls and their inputs stay, so "uska total?" still knows who "uska" is.
 * A question the owner was asked ("is this a repeat?") stays: their answer only means something
 * next to it, and the tools check it before recording.
 */
export function forgetOldToolResults(messages: ModelMessage[]): ModelMessage[] {
  let lastOwner = messages.length - 1;
  while (lastOwner >= 0 && messages[lastOwner]!.role !== "user") lastOwner--;
  return messages.map((message, index) => {
    if (index >= lastOwner || message.role !== "tool") return message;
    return {
      ...message,
      content: message.content.map((part) =>
        part.type === "tool-result" && !isOpenQuestion(part.output) ? { ...part, output: { type: "text" as const, value: ACTIONS.test(part.toolName) ? OLD_ACTION : OLD_RESULT } } : part,
      ),
    };
  });
}

function isOpenQuestion(output: { type: string; value?: unknown }) {
  // A possible repeat, a supplier quote, and a sale held back with a quote to restock all wait for the owner's answer in their next message.
  const status = output.type === "json" ? (output.value as { status?: unknown } | null)?.status : undefined;
  return status === "possible_repeat" || status === "quoted" || status === "not_enough_stock";
}

/**
 * True when the owner was asked about this exact repeat before their latest message, so a
 * "yes, it's new" from them can be trusted. A model setting confirmedNew on its own can't be:
 * in testing it did, and the same payment was saved twice. `customer` is the supplier for money
 * given to one.
 */
export function ownerWasAskedAboutRepeat(messages: ModelMessage[], customer: string, amount: string): boolean {
  let lastOwner = messages.length - 1;
  while (lastOwner >= 0 && messages[lastOwner]!.role !== "user") lastOwner--;
  return messages.slice(0, Math.max(lastOwner, 0)).some(
    (message) =>
      message.role === "tool" &&
      message.content.some((part) => {
        if (part.type !== "tool-result" || part.output.type !== "json") return false;
        const value = part.output.value as { status?: unknown; customer?: unknown; supplier?: unknown; amount?: unknown } | null;
        return value?.status === "possible_repeat" && (value.customer ?? value.supplier) === customer && value.amount === amount;
      }),
  );
}

/** Keeps roughly the last `max` messages, always starting at an owner message so tool calls stay paired. */
export function trimThread(messages: ModelMessage[], max = 40): ModelMessage[] {
  if (messages.length <= max) return messages;
  for (let i = messages.length - max; i < messages.length; i++) {
    if (messages[i]!.role === "user") return messages.slice(i);
  }
  return messages.slice(-1);
}
