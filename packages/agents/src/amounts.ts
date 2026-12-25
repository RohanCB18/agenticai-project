import type { ModelMessage } from "ai";

// The amount the owner named, read by code from their own words. Live, "Sharma Traders ko 100
// rupaye payment kar do" twice got "poora 3,900 payment karun?": the model was asked to pass the
// owner's amount to supplierDues and didn't, so the tool reads it from the message itself.

const CURRENCY = String.raw`(?:₹|rs\.?|inr|rupees?|rupaye|rupaiye|rupay|rupiya|रुपये|रुपए|रुपया|ರೂಪಾಯಿ)`;
const NUMBER = String.raw`(\d[\d,]*(?:\.\d{1,2})?)`;
// A currency word on either side of a number, not inside another word ("Traders 100" isn't "rs 100").
const NEXT_TO_CURRENCY = [
  new RegExp(String.raw`(?<![\p{L}\p{N}])${CURRENCY}\s*${NUMBER}`, "iu"),
  new RegExp(String.raw`${NUMBER}\s*${CURRENCY}(?![\p{L}])`, "iu"),
];
// A number standing alone, not part of a name or code like "ST-2" or "2026-11".
const LONE_NUMBER = /(?<![\p{L}\p{N}_.,/-])(\d[\d,]*(?:\.\d{1,2})?)(?![\p{L}\p{N}_,/-])/gu;

const toRupees = (digits: string) => {
  const value = Number(digits.replaceAll(",", ""));
  return Number.isFinite(value) && value > 0 ? value : null;
};

/** The rupee amount in a message: one next to a currency word, else the only number in it. */
export function amountInWords(text: string): number | null {
  for (const pattern of NEXT_TO_CURRENCY) {
    const match = pattern.exec(text);
    if (match?.[1]) return toRupees(match[1]);
  }
  const lone = [...text.matchAll(LONE_NUMBER)].map((m) => m[1]!);
  return lone.length === 1 ? toRupees(lone[0]!) : null;
}

const HOW_MUCH = /\b(?:kitn[aeiy]|eshtu|yeshtu|estu|evvalavu|evlo|koto|how much)\b|कितन|ಎಷ್ಟು|எவ்வளவு|কত/i;

/** "Sharma Traders ko kitna dena hai?": the owner asks for a figure, so a number in the message isn't it. */
export const asksHowMuch = (text: string) => HOW_MUCH.test(text);

const YES = /^(?:haa?n?|haa+|ha+n?|yes|yeah|ok|okay|ji|sure|pay|howdu|haudu|sari|aama?|हाँ|हां|हा|जी|ठीक|ಹೌದು|ಸರಿ|ஆமா|ஆமாம்|சரி|হ্যাঁ|হাঁ)(?![\p{L}\p{M}\p{N}])/iu;
const NO = /(?<![\p{L}\p{M}])(?:no|not|nahi+n?|nah|mat|beda|venda|vendam|नहीं|मत|ಬೇಡ|வேண்டாம்|না)(?![\p{L}\p{M}])/iu;

/**
 * The question of Munshi's that the owner has just said yes to, and the amount in it: Munshi's last
 * message asked it, and their answer is a short yes. Null when the answer is anything else.
 */
export function yesToQuestion(messages: ModelMessage[]): { question: string; amount: number | null } | null {
  const answer = lastOwnerText(messages).trim();
  if (answer.split(/\s+/).length > 4 || !YES.test(answer) || NO.test(answer)) return null;
  return lastQuestion(messages);
}

/** The question Munshi ended on just before the owner's latest message, and the amount in it. */
export function lastQuestion(messages: ModelMessage[]): { question: string; amount: number | null } | null {
  let owner = messages.length - 1;
  while (owner >= 0 && messages[owner]!.role !== "user") owner--;
  const asked = messages
    .slice(0, Math.max(owner, 0))
    .filter((m) => m.role === "user" || (m.role === "assistant" && plainText(m)))
    .at(-1);
  if (asked?.role !== "assistant") return null;
  const text = plainText(asked);
  const end = text.lastIndexOf("?");
  if (end < 0) return null;
  // Only the question itself: the sentences before it may name other amounts.
  const question = text.slice(0, end).split(/[!?।\n]|\.(?=\s+\p{Lu})/u).at(-1) ?? "";
  return { question, amount: amountAsked(question) };
}

// "kya 100 bhejun": a number right before the word for paying needs no currency.
const RIGHT_BEFORE_PAYING = new RegExp(String.raw`(?<![\p{L}\p{N}_.,/-])${NUMBER}\s+(?:ka\s+)?(?:bhej|pay|transfer|send|kalis|भेज|पेमेंट|ಕಳ)`, "iu");
/** "₹100 bhejun ya poora ₹3,900?" */
const OR_AMOUNT = new RegExp(String.raw`(?<![\p{L}\p{M}])(?:ya|or|athava|या|ಅಥವಾ)\s+(?:\S+\s+){0,3}?(?:${CURRENCY}\s*)?\d`, "iu");

/**
 * The amount a question of Munshi's asks about: the one nearest its end. With real Sarvam, "Unka total
 * ₹3,900 baaki hai, Sharma Traders ko ₹100 bhejun?" and a "haan" brought up a button for ₹3,900, the
 * first amount in the sentence.
 */
function amountAsked(question: string): number | null {
  const plain = question.replace(/\([^)]*\)/g, " ");
  const inOrder = plain.split(/,(?!\d)|[;:–—]/u).map((clause) =>
    [...NEXT_TO_CURRENCY, RIGHT_BEFORE_PAYING]
      .flatMap((pattern) => [...clause.matchAll(new RegExp(pattern.source, "giu"))].map((m) => ({ at: m.index + m[0].indexOf(m[1]!), digits: m[1]! })))
      .sort((a, b) => a.at - b.at),
  );
  const amounts = inOrder.flat();
  // Of two amounts to choose from, a yes is taken for the first, as it is what was asked.
  const found = OR_AMOUNT.test(plain) ? amounts[0] : amounts.at(-1);
  return found ? toRupees(found.digits) : null;
}

/**
 * The amount the owner has just said yes to. Live, "Ab Sharma Traders ko ₹17,472 pay karein?" got
 * "haan" while older orders were unpaid too, so the whole due was a different amount from the one
 * they agreed to.
 */
export const agreedAmount = (messages: ModelMessage[]): number | null => yesToQuestion(messages)?.amount ?? null;

function plainText(message: ModelMessage): string {
  if (typeof message.content === "string") return message.content.trim();
  return message.content.map((part) => (part.type === "text" ? part.text : "")).join(" ").trim();
}

/** What the owner said last, as text. */
export function lastOwnerText(messages: ModelMessage[]): string {
  let last: ModelMessage | undefined;
  for (const message of messages) if (message.role === "user") last = message;
  if (!last || last.role !== "user") return "";
  if (typeof last.content === "string") return last.content;
  return last.content.map((part) => (part.type === "text" ? part.text : "")).join(" ");
}
