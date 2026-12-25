import type { LanguageModelV4 } from "@ai-sdk/provider";
import type { Language } from "@munshi/db";
import { isStepCount, type ModelMessage, ToolLoopAgent, type InferAgentUIMessage, wrapLanguageModel } from "ai";
import { agreedPayment, makesCall, onlyToReport } from "./agreed-payment";
import { type Channel, type Desk, deskInstructions, deskTools, handedOffTo, handOffTool, justHandedOff, type Route, routeMessage } from "./desks";
import type { ChartRunner } from "./charts";
import type { KnowledgeBase } from "./knowledge";
import { chosenLanguageRule, plainlyHindi, standingLanguage, withoutOldLanguageWishes } from "./language-choice";
import type { KhataStore } from "./store";
import type { SupplierAgent } from "./supplier";
import { findMentions, type Mention, mentionsHint, mentionsNote, onlyAboutSupplier } from "./mentions";
import { alreadyPaidNote, alreadyPaidSupplier, onlyThatPayment, PAYING_TOOLS, savesAtOnce, SAVING_TOOLS } from "./outside-payment";
import { completedActions, heldBack, reportsEntry } from "./receipts";
import { passToRightDesk } from "./redirect";
import { forgetOldToolResults, withoutOldSlips } from "./threads";
import { createKhataTools, paymentLinkApproval } from "./tools";
import type { DetectedLanguage } from "./voice";

const REPLY_LANGUAGES: Record<string, string> = {
  "hi-IN": "Hindi",
  "kn-IN": "Kannada",
  "ta-IN": "Tamil",
  "te-IN": "Telugu",
  "bn-IN": "Bengali",
  "ml-IN": "Malayalam",
  "mr-IN": "Marathi",
  "gu-IN": "Gujarati",
  "pa-IN": "Punjabi",
};

const SCRIPTS: Record<string, string> = {
  "hi-IN": "Devanagari (हिंदी)",
  "kn-IN": "Kannada script (ಕನ್ನಡ)",
  "ta-IN": "Tamil script (தமிழ்)",
  "te-IN": "Telugu script (తెలుగు)",
  "bn-IN": "Bengali script (বাংলা)",
  "ml-IN": "Malayalam script (മലയാളം)",
  "mr-IN": "Devanagari (मराठी)",
  "gu-IN": "Gujarati script (ગુજરાતી)",
  "pa-IN": "Gurmukhi (ਪੰਜਾਬੀ)",
};

/** The instruction that pins a reply to the owner's latest language. Null when it can't be named. */
export function replyLanguageRule(detected: DetectedLanguage): string | null {
  const latin = detected.scriptCode === "Latn";
  if (detected.languageCode === "en-IN") return "The owner's latest message is in English. Reply only in English, with no Hindi words, even if earlier messages were in Hindi.";
  const name = REPLY_LANGUAGES[detected.languageCode];
  if (!name) return null;
  // Live, a third of Kannada-script questions about balances and stock came back in English letters:
  // the examples in the instructions are romanised, and the tools answer in English. So the script
  // is named, with a word of it.
  const script = SCRIPTS[detected.languageCode] ?? "its own script";
  // The instructions' example questions are in Hindi: live, a Kannada reply ended "Order karun?".
  const question = name === "Hindi" ? "" : ` Ask any question in ${name} too, never in Hindi ("karun?").`;
  return latin
    ? `The owner's latest message is ${name} written in English letters. Reply in ${name}, written in English letters.${question}`
    : `The owner's latest message is in ${name}, in ${script}. Reply only in ${name} written in ${script}, names included, never in English letters, even though the tools answer in English.${question}`;
}

/**
 * Follows the language rule. Live, "from now on, talk in Kannada only" was saved as a shop
 * preference, but the next Hinglish message was still answered in Hinglish, with one Kannada
 * word ("naale") mixed in: the per-message rule, read last, fought the preference. A standing
 * choice of language is the owner's, so it wins.
 */
export const STANDING_LANGUAGE_RULE =
  "Exception: if the owner has asked you to always reply in one language (it is among what the owner asked you to remember), reply only in that language, every time, whatever language this message is in. Never mix two languages in one reply.";

/** Read on every step: earlier replies in the chat quote figures that may have changed since. */
export const FRESH_FIGURES_RULE =
  "Balances, payments and stock may have changed since earlier messages (bills, payments, other devices). Never repeat a figure from earlier in the chat: call the tool again in this turn before stating any balance or stock.";

/** Adds a note as the last thing the model reads, for this call only: it never joins the thread. */
function withClosingNote(model: LanguageModelV4, note: string) {
  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: "v4",
      transformParams: async ({ params }) => ({ ...params, prompt: [...params.prompt, { role: "system", content: note }] }),
    },
  });
}

/**
 * Read while an owner's report of money or goods changing hands has no entry yet. Live, the
 * owner resent "Ramesh ne 200 diye" and the model copied its earlier balance-only answer.
 */
export const RECORD_IT_NOTE =
  "The owner's latest message reports money or goods changing hands. Record it with the right tool before answering anything else; the tool says if it looks like a repeat. Only if it is clearly a question about an old entry, ask instead.";

/** True once this turn saved an entry, or a tool held it back (a repeat, or not enough stock). */
function entrySettledThisTurn(messages: ModelMessage[]) {
  let lastOwner = messages.length - 1;
  while (lastOwner >= 0 && messages[lastOwner]!.role !== "user") lastOwner--;
  const turn = messages.slice(lastOwner + 1);
  const asked = turn.some(
    (message) =>
      message.role === "tool" &&
      message.content.some((part) => part.type === "tool-result" && part.output.type === "json" && heldBack(part.output.value)),
  );
  return asked || completedActions(turn).length > 0;
}

/** True once a tool has answered since the owner's latest message. */
function hasResultThisTurn(messages: ModelMessage[]) {
  for (let i = messages.length - 1; i >= 0 && messages[i]!.role !== "user"; i--) {
    const message = messages[i]!;
    if (message.role === "tool" && message.content.some((part) => part.type === "tool-result")) return true;
  }
  return false;
}

/** The newest thing the owner wrote, ignoring tool messages that follow it. */
function latestOwnerText(messages: ModelMessage[]) {
  const last = messages.filter((message) => message.role === "user").at(-1);
  if (!last) return "";
  return typeof last.content === "string" ? last.content : last.content.map((part) => (part.type === "text" ? part.text : "")).join(" ");
}

// "QR" as speech-to-text writes it in each language.
const QR_WORDS = /\bqr\b|क्यूआर|ಕ್ಯೂಆರ್|க்யூஆர்|কিউআর/i;

/** True when the newest message is the owner asking for a QR. */
export function asksForQr(messages: ModelMessage[]) {
  const last = messages.at(-1);
  if (last?.role !== "user") return false;
  const text = typeof last.content === "string" ? last.content : last.content.map((part) => (part.type === "text" ? part.text : "")).join(" ");
  return QR_WORDS.test(text);
}

export type KhataAgentOptions = {
  model: LanguageModelV4;
  store: KhataStore;
  shopName: string;
  language: Language;
  approvalSecret?: string;
  channel?: Channel;
  /** Names the language of the owner's latest message. Without it, the instructions alone decide. */
  detectLanguage?: (text: string) => Promise<DetectedLanguage | null>;
  /** One more closing note for this run, e.g. after a reply claimed an action no tool took. */
  extraNote?: string;
  /** Route each message to a specialist desk (default). False runs one agent with every tool. */
  specialists?: boolean;
  /** Told which desk took the message, for logs and evals. */
  onRoute?: (route: Route) => void;
  /** The wholesaler to restock from (an A2A agent). */
  supplier?: SupplierAgent;
  /** Reference knowledge Munshi answers from with citations (official GST rates). */
  knowledge?: KnowledgeBase;
  /** Runs chart programs in an isolated sandbox. */
  charts?: ChartRunner;
  /** Starts a background lookup on the official GST portal. */
  portal?: { start(question: string): Promise<void | "no_inbox"> };
  /**
   * What Munshi remembers that matters to this message (the owner's words, and the customers it
   * names), as a note. Without it, the shop's latest facts are shown whatever the message is.
   */
  recall?: (text: string, customerNames: string[]) => Promise<string | null>;
};

const SHOP_FACTS_SHOWN = 12;

/** The owner's shop-wide preferences, so they apply without the model having to look them up. */
async function shopFactsNote(store: KhataStore) {
  const facts = (await store.memories(null)).slice(-SHOP_FACTS_SHOWN);
  return facts.length ? `What the owner asked you to remember about the shop:\n${facts.map((m) => `- ${m.fact}`).join("\n")}` : null;
}

export function createKhataAgent({ model: baseModel, store, shopName, language, approvalSecret, channel, detectLanguage, extraNote, specialists = true, onRoute, supplier, knowledge, charts, portal, recall }: KhataAgentOptions) {
  const model = passToRightDesk(baseModel);
  // One lookup per turn for each note; every step of the loop reuses it. Failures aren't fatal.
  let shopFacts: Promise<string | null> | undefined;
  let languageRule: Promise<string | null> | undefined;
  let languageChosen = false;
  const replyRule = (messages: ModelMessage[]) => {
    languageRule ??= (async () => {
      const text = latestOwnerText(messages);
      const detected = !text || !detectLanguage ? null : plainlyHindi(text) ? { languageCode: "hi-IN", scriptCode: "Latn" } : await detectLanguage(text).catch(() => null);
      const rule = detected ? replyLanguageRule(detected) : null;
      const aboutCustomer = (await mentionsFor(messages).catch(() => [])).some((m) => m.customers.length > 0);
      const choice = await standingLanguage(store, text, aboutCustomer).catch(() => null);
      languageChosen = choice !== null;
      if (choice) return chosenLanguageRule(choice, rule);
      return rule ? `${rule} ${STANDING_LANGUAGE_RULE}` : STANDING_LANGUAGE_RULE;
    })();
    return languageRule;
  };
  // Which customers and products the owner's words name, from the shop's own records. Both the
  // router and the desk get it, so neither has to guess whether "akki" is a person or rice.
  let mentions: Promise<Mention[]> | undefined;
  const mentionsFor = (messages: ModelMessage[]) => {
    mentions ??= (async () => {
      const text = latestOwnerText(messages);
      if (!text) return [];
      const [customers, products, suppliers] = await Promise.all([store.listCustomers(), store.listProducts(), store.listSuppliers().catch(() => [])]);
      return findMentions(text, customers, products, suppliers);
    })().catch(() => []);
    return mentions;
  };
  // Money the owner has already given a supplier: something to write down, never something to pay.
  let alreadyPaid: Promise<false | { save: boolean; only: boolean }> | undefined;
  const alreadyPaidFor = (messages: ModelMessage[]) => {
    alreadyPaid ??= Promise.all([mentionsFor(messages), store.listSuppliers()])
      .then(([found, suppliers]) => alreadyPaidSupplier(messages, found, suppliers) && { save: savesAtOnce(messages, found, suppliers), only: onlyThatPayment(messages, suppliers) })
      .catch(() => false as const);
    return alreadyPaid;
  };
  let route: Promise<Route> | undefined;
  const routeFor = (messages: ModelMessage[]) => {
    route ??= specialists
      ? Promise.all([mentionsFor(messages), alreadyPaidFor(messages)])
          .then(([found, paid]) => routeMessage(model, messages, asksForQr(messages), mentionsHint(found), paid !== false || onlyAboutSupplier(latestOwnerText(messages) ?? "", found)))
          .then((r) => (onRoute?.(r), r))
      : Promise.resolve<Route>({ desk: "general", by: "fallback", ms: 0, tokens: 0 });
    return route;
  };

  return new ToolLoopAgent({
    model,
    instructions: deskInstructions("general", shopName, language, channel),
    tools: { ...createKhataTools(store, shopName, { supplier, knowledge, charts, portal }), handOff: handOffTool },
    // Money only moves after the owner says yes; approvals are HMAC-signed so a
    // client cannot forge one.
    toolApproval: {
      // The request carries the amount, worked out from the khata, for the owner to see on the button.
      sendPaymentLink: (input) => paymentLinkApproval(store, input),
      placeSupplierOrder: "user-approval",
      paySupplier: "user-approval",
    },
    experimental_toolApprovalSecret: approvalSecret,
    stopWhen: isStepCount(8),
    telemetry: { functionId: "munshi-agent" }, // names the agent's spans in Langfuse when tracing is on
    prepareStep: async ({ stepNumber, messages: sent }) => {
      // Later steps start from these, so cleaning the chat once is enough.
      const messages = stepNumber === 0 ? withoutOldSlips(sent) : sent;
      // A yes to paying a supplier needs no model, only the owner's button.
      const agreed = stepNumber === 0 ? await agreedPayment(store, messages).catch(() => null) : null;
      if (agreed) {
        onRoute?.({ desk: "stock", by: "agreed", ms: 0, tokens: 0 });
        return { messages, model: makesCall(baseModel, "paySupplier", agreed), activeTools: ["paySupplier" as const] };
      }
      // The model follows the recent chat over rules at the top of the prompt, so the reply
      // language and the freshness rule are the last thing it reads. The freshness rule stops once
      // this turn has a tool result: shown on every step, the model kept re-calling tools until the
      // step limit and never answered. The desk, language and shop facts are looked up together.
      shopFacts ??= (recall ? mentionsFor(messages).then((found) => recall(latestOwnerText(messages) ?? "", [...new Set(found.flatMap((m) => m.customers))])) : shopFactsNote(store)).catch(() => null);
      const [rule, facts, routed, found, paidAlready] = await Promise.all([replyRule(messages), shopFacts, routeFor(messages), mentionsFor(messages), alreadyPaidFor(messages)]);
      const fresh = hasResultThisTurn(messages) ? null : FRESH_FIGURES_RULE;
      const settled = entrySettledThisTurn(messages);
      const recordIt = settled ? null : paidAlready ? alreadyPaidNote(messages) : reportsEntry(latestOwnerText(messages)) ? RECORD_IT_NOTE : null;
      const note = [facts && languageChosen ? withoutOldLanguageWishes(facts) : facts, mentionsNote(found), recordIt, fresh, rule, extraNote].filter(Boolean).join("\n");

      // A desk that got the wrong message passes it on once; the turn then stays at that desk.
      const handedOff = handedOffTo(messages);
      const desk: Desk = handedOff ?? routed.desk;
      // Force the tool for QR requests: in live testing the model said "QR ready" without calling
      // it. An owner showing a customer a QR that doesn't exist is not something to leave to a prompt.
      // (Sarvam rejects naming a tool in tool_choice, so offer only this tool and require a call.)
      const forceQr = stepNumber === 0 && asksForQr(messages);
      // Money already given, with the supplier and the amount: saved first, whatever else was said.
      // Not when this turn has saved it: after an empty reply, the app asks again with that result in hand.
      const forceSave = stepNumber === 0 && !settled && paidAlready !== false && paidAlready.save;
      // A hand-off means a tool is needed, so the desk that receives it must call one.
      const mustAct = forceQr || forceSave || justHandedOff(messages);
      const offered = deskTools(desk, !handedOff);
      // Saved, and nothing else was said: only a reply is left. It keeps the one tool, which won't save
      // the same payment twice: left with none, real Sarvam ended without a word 6 times in 50.
      const forPaid = (only: boolean) =>
        offered.filter((name) => (!settled ? SAVING_TOOLS.includes(name) : only ? name === "recordSupplierPayment" : !PAYING_TOOLS.includes(name)));
      return {
        ...(note ? { model: withClosingNote(model, note) } : {}),
        // Without the old figures to copy, the model has to look them up again.
        ...(stepNumber === 0 ? { messages: forgetOldToolResults(messages) } : {}),
        instructions: deskInstructions(desk, shopName, language, channel),
        activeTools: onlyToReport(messages) ? [] : forceQr ? ["showPaymentQr" as const] : forceSave ? ["recordSupplierPayment" as const] : paidAlready ? forPaid(paidAlready.only) : offered,
        ...(mustAct ? { toolChoice: "required" as const } : {}),
      };
    },
  });
}

export type KhataAgent = ReturnType<typeof createKhataAgent>;
/** Owner messages say if they were spoken; replies say which desk answered. */
export type KhataMessageMetadata = { source?: "voice"; desk?: Desk };
export type KhataUIMessage = InferAgentUIMessage<KhataAgent, KhataMessageMetadata>;
