import type { ModelMessage } from "ai";
import { formatINR, rupeesToPaise } from "@munshi/db";
import { amountInWords, asksHowMuch, lastOwnerText, lastQuestion } from "./amounts";
import { normalise } from "./match";
import { type Mention, onlyAboutSupplier } from "./mentions";
import type { ToolName } from "./desks";

// "Sharma Traders ko 500 cash diye": the money has already changed hands. Real Sarvam took that for
// a request and offered to send another ₹500 by UPI, 4 times out of 4 (23 Dec 2026). Whether money
// was given or is to be sent is in the verb, so code reads it, and for a payment already made the
// model isn't shown the tools that pay.

/** Not for a message like that: the tools that lead to paying, and passing it on to another desk. */
export const PAYING_TOOLS: readonly ToolName[] = ["supplierDues", "paySupplier", "handOff"];

// A whole word in any script: \b knows only English letters.
const word = (pattern: string) => new RegExp(String.raw`(?<![\p{L}\p{M}\p{N}])(?:${pattern})(?![\p{L}\p{M}\p{N}])`, "iu");

// Giving, sending or paying, in the past tense.
const GAVE = [
  word(String.raw`diy[ae]|di|dedi(?:ya|ye)?|bhej[ae]|bheji|chuk[a]?y[ae]|pakday[ae]|thamay[ae]`), // Hinglish: "500 diye", "bhej diya"
  word(String.raw`pay(?:ment)?\s+(?:kiya|ki|kiye|ho\s*ga(?:ya|yi|i))`),
  word(String.raw`paid|gave|given|handed|transferred|sent`), // English
  word(String.raw`दिए|दिये|दिया|दी|भेजे|भेजा|भेजी|चुकाए|चुकाया|पेमेंट\s+(?:किया|की|हो\s*गय[ाी])`), // Hindi
];
// Kannada, Tamil and Bengali put who gave in the verb's ending, so the supplier must be the one given to.
const GAVE_TO = [
  word(String.raw`kott(?:e|[iey]\p{L}*|a\p{L}*|r\p{L}*|v\p{L}*)|kal[iu]?s(?:idd?\p{L}+|de)|pay(?:ment)?\s+ma+did\p{L}*`), // Kannada in English letters
  /ಕೊಟ್ಟ(?!ು)|ಕಳು?ಹ?ಿಸಿದ|(?:ಪೇಮೆಂಟ್|ಪಾವತಿ)\s*ಮಾಡಿದ/u, // Kannada
  word(String.raw`[kg][ou]du(?:th|tt|t)(?:en|ten|utt?en|a+chu|om)|anupp?i(?:tten|nen)`), // Tamil in English letters
  /(?:கொடுத்|குடுத்)(?:தேன்|துட்டேன்|துவிட்டேன்|தாச்சு|தோம்)|அனுப்பி(?:னேன்|ட்டேன்|விட்டேன்)/u, // Tamil
  word(String.raw`diy?ech?hi|dilam|pathiy?ech?hi`), // Bengali in English letters
  /দি(?:য়|য়)েছি|দিলাম|পাঠি(?:য়|য়)েছি/u, // Bengali
];
/** "Kotte", "koduthen": I gave. The verb says who gave, so nobody need be named: "illa, cash kotte". */
const I_GAVE = [
  word(String.raw`kott(?:e|[iy]d+(?:ini|ivi|eeni|eene|ene|e))|[kg][ou]du(?:th|tt|t)(?:en|ten|utt?en)`),
  /ಕೊಟ್ಟ(?:ೆ|ಿದ್ದೇನೆ|ಿದ್ದೀನಿ|ಿದ್ದೆ)(?![\p{L}\p{M}])/u,
  /(?:கொடுத்|குடுத்)(?:தேன்|துட்டேன்|துவிட்டேன்)/u,
];
/** Marks who was given to: ko, ge, ku, ke, to. */
const TO_THEM = /(?<![\p{L}\p{M}])(?:ko|\p{L}*ge|\p{L}*k?ku|ke|to|unko|usko|unhe|them|him|her)(?![\p{L}\p{M}])|को(?![\p{L}\p{M}])|ಗೆ|க்கு|কে(?![\p{L}\p{M}])/iu;
/** "Sharma Traders ne 20 kg diya": the supplier is the one who gave. */
const THEY_GAVE = /(?<![\p{L}\p{M}])(?:ne|ने)(?![\p{L}\p{M}])/iu;
const CAME_BACK = /(?<![\p{L}\p{M}])(?:wapas|vapas|waapas|return(?:ed)?|refund(?:ed)?|back|वापस|ವಾಪಸ್)(?![\p{L}\p{M}])|\b(?:gave|sent|paid|handed)\s+(?:me|us)\b/iu;

const MONEY =
  /(?<![\p{L}\p{M}])(?:cash|naga?d|nakad|pais[ae]|payment|pay|paid|upi|g\s?pay|google\s?pay|phone\s?pe|paytm|rupa?[iy]\p{L}*|rupees?|rs|cheque|neft|imps|duddu|hana|panam|taka)(?![\p{L}\p{M}])|₹|कैश|नकद|पैसे|पैसा|पेमेंट|रुप|यूपीआई|ಕ್ಯಾಶ್|ನಗದು|ಹಣ|ದುಡ್ಡು|ಪೇಮೆಂಟ್|ಪಾವತಿ|ರೂಪಾಯಿ|பணம்|ரூபா|কাশ|ক্যাশ|টাকা/iu;
/** "20 kg", "5 packet": goods, not money. */
const GOODS_AMOUNT = /\d[\d,.]*\s*(?:kgs?|kilos?|gms?|grams?|g|ltrs?|lit(?:re|er)s?|l|ml|pkts?|packets?|packs?|pcs?|pieces?|box(?:es)?|bags?|bori|cartons?|dozens?|bottles?|किलो|लीटर|पैकेट|ಕೆಜಿ|ಕಿಲೋ|ಲೀಟರ್|ಪ್ಯಾಕೆಟ್|கிலோ|লিটার|কেজি)(?![\p{L}\p{M}])/giu;

const ASKS = /(?<![\p{L}\p{M}])(?:kya|kab|did|when|whether|have\s+(?:i|we)|has|yaavaga|yavaga|eppo|kobe|क्या|कब|ಯಾವಾಗ|எப்போ|কবে)(?![\p{L}\p{M}])|\bkott\w*(?:ya|ra+)\b/iu;
/** "Nahi diye", "500 nahi 400 diye the": not given, or a correction of what was said before. */
const NOT_GIVEN =
  /(?<![\p{L}\p{M}])(?:nahi+n?|nai|नहीं|नही)\s+(?:(?:₹|rs\.?)?\s*\d[\d,.]*\s+)?(?:(?:rupa?[iy]\p{L}*|rs|रुपये|रुपए)\s+)?(?:diy|di(?![\p{L}\p{M}])|bhej|kiya|ho|chuk|pay|दि|दी|भेज|किया|हु)|(?:diy[ae]|दिए|दिये|दिया|bheja|भेजा)\s+(?:nahi|नहीं)|\b(?:not|never|\w+n'?t)\s+(?:yet\s+)?(?:been\s+)?(?:paid|gave|given|give|sent|pay)\b|\bkott\w*illa\b|ಕೊಟ್ಟಿಲ್ಲ/iu;
/** "500 de diye jayen", "should be paid": still to be done. */
const TO_BE_DONE = /(?<![\p{L}\p{M}])(?:diy[ae]|di)\s+(?:ja(?:ye|yen|yein|e|en|o|na|aye)|kar(?:o|na|en|ein|iye))(?![\p{L}\p{M}])|\b(?:be|get|to)\s+(?:be\s+)?(?:paid|given|sent)\b/iu;
const PLACED_ORDER = /(?:order|ऑर्डर|ಆರ್ಡರ್)\s+(?:de\s+|दे\s+)?(?:diy|di(?![\p{L}\p{M}])|kiya|kar|bhej|दि|दे|कि|कर|kott|given|sent)/iu;
/** The same message also asks Munshi to pay: "500 diye, 1000 aur bhej do". Then the model needs every tool. */
const PAY_TOO =
  /(?<![\p{L}\p{M}])(?:(?:bhej|chuka|de|pay\s*kar|payment\s*kar|transfer\s*kar)\s*(?:do|dena|dijiye|dijiyega|dein|den|du+n?|doon?)|bhejo|bhejna|(?:pay|payment|transfer)\s*kar(?:o|na|iye)|kodi|kodu|kalsi|kalisi|भेज\s*(?:दो|दीजिए|देना)|भेजो|दे\s*दो|कर\s*दो|ಕೊಡಿ|ಕಳಿಸಿ|ಕಳುಹಿಸಿ)(?![\p{L}\p{M}])|\b(?:send|transfer|pay)\s+(?:him|her|them|another|₹|rs|\d)/iu;

/** True when these words say it was handed over, so not through a Cashfree page Munshi sent. */
export const saysByHand = (text: string) =>
  /(?<![\p{L}\p{M}])(?:cash|naga?d|nakad|naqa?d|cheque|by\s+hand|haath\s+(?:mein|me|se))(?![\p{L}\p{M}])|कैश|नकद|चेक|ಕ್ಯಾಶ್|ನಗದು|ಚೆಕ್|ரொக்க|কাশ|ক্যাশ|নগদ/iu.test(text);

const NOT_CASH =
  /(?<![\p{L}\p{M}])(?:upi|g\s?pay|google\s?pay|phone\s?pe|paytm|bhim|online|bank|account|net\s?banking|neft|imps|rtgs|transfer\w*|che(?:que|ck)|यूपीआई|जीपे|गूगल\s?पे|फोन\s?पे|फ़ोन\s?पे|पेटीएम|ऑनलाइन|बैंक|चेक)(?![\p{L}\p{M}])|ಯುಪಿಐ|ಜಿ\s?ಪೇ|ಗೂಗಲ್\s?ಪೇ|ಫೋನ್\s?ಪೇ|ಪೇಟಿಎಂ|ಆನ್‌?ಲೈನ್|ಬ್ಯಾಂಕ್|ಚೆಕ್|யுபிஐ|ஜிபே|கூகுள்\s?பே|போன்\s?பே|வங்கி|ইউপিআই|জিপে|গুগল\s?পে|ফোন\s?পে|ব্যাংক|ব্যাঙ্ক/iu;

/**
 * True when the owner named UPI, a bank or a cheque, in this message or the one before it ("GPay se
 * diya", "Kitna?", "500"). After Munshi's own "₹500 UPI pe jayega, bhejun?", real Sarvam once saved
 * "pehle hi de diya" as paid by UPI, which the owner never said.
 */
export function saysNotCash(messages: ModelMessage[]): boolean {
  const before = messages.slice(0, Math.max(messages.map((m) => m.role).lastIndexOf("user"), 0));
  return NOT_CASH.test(lastOwnerText(messages)) || NOT_CASH.test(lastOwnerText(before));
}

/**
 * True when these words say money was given: past tense, not a question, a refusal, goods or a
 * request. Just after "₹500 bhejun?", "pehle hi de diya" needs no word for money (`aboutMoney`).
 */
export function saysMoneyGiven(text: string, aboutMoney = false): boolean {
  const said = text.normalize("NFC").replace(DONT_PAY, " ");
  const gaveTo = I_GAVE.some((p) => p.test(said)) || (GAVE_TO.some((p) => p.test(said)) && TO_THEM.test(said));
  if (!gaveTo && !GAVE.some((p) => p.test(said))) return false;
  if (THEY_GAVE.test(said) && !TO_THEM.test(said)) return false;
  if (FIX_ENTRY.test(said) || LENT.test(said) || CAME_BACK.test(said) || NOT_GIVEN.test(said) || TO_BE_DONE.test(said) || PLACED_ORDER.test(said) || PAY_TOO.test(said) || ASKS.test(said)) return false;
  const amount = amountGiven(said);
  // "Sharma ko 500 diye aur Gupta ko 300 diye" has no one amount, but is still about money.
  const money = amount !== null || aboutMoney || MONEY.test(said) || NUMBER_WORD.test(said) || /(?<!\d)\d{1,6}(?!\d)/.test(said.replace(GOODS_AMOUNT, " "));
  if (!money) return false;
  // "Sharma ko 500 diye, ab kitna baaki hai?" reports and asks; "500 diye?" and "kitna diya" only ask.
  return asksHowMuch(said) ? amount !== null : !said.includes("?");
}

/** "500 diye the wo delete karo", "galat likha": about an entry already made, not a new one. */
const FIX_ENTRY =
  /(?<![\p{L}\p{M}])(?:delete|remove|undo|cancel|(?:hata|hataa|mita|nikal|kaat)\s*(?:do|dena|dijiye|de|o)|hatao|mitao|galat|galti|ki\s+jaga?h|instead|wrong|mistake|tegedu?|tegi|tappu|गलत|गलती|हटा\s*(?:दो|दीजिए|देना)|हटाओ|डिलीट|ತಪ್ಪು|ತೆಗೆದು|ತೆಗೆಯಿರಿ|ಡಿಲೀಟ್)(?![\p{L}\p{M}])/iu;
/** Lent to them, which they owe back: not paid. */
const LENT = /(?<![\p{L}\p{M}])(?:udha+r|udhar[ie]|loan|lent|karz[ae]?|sa+la|उधार|कर्ज़?|ಸಾಲ)(?![\p{L}\p{M}])/iu;
/** "Mat bhejo, cash diye the": what Munshi must not do says nothing about what was done. */
const DONT_PAY = /(?<![\p{L}\p{M}])(?:(?:mat|nahi+n?|na)\s+(?:bhej(?:o|na|iye)|dena|karo|karna|do)|bhej(?:o|na)\s+mat|(?:don'?t|do\s+not|no\s+need\s+to)\s+(?:send|pay|transfer)|kalis\p{L}*\s*beda|मत\s+(?:भेजो|भेजना|करो|दो)|नहीं\s+भेजना)(?![\p{L}\p{M}])/giu;
/** Amounts said in words, as in a voice note: "paanch sau diye". */
const NUMBER_WORD = /(?<![\p{L}\p{M}])(?:sau|hazaa?r|hajaa?r|lakh|hundred|thousand|\p{L}*nooru|sa+vira|सौ|हज़ार|हजार|लाख)(?![\p{L}\p{M}])|ನೂರ|ಸಾವಿರ|நூறு|ஆயிரம்|হাজার/iu;
/** A supplier's name in its own script isn't matched to "SHARMA TRADERS", but the kind of business in it shows what it is. */
const TRADE_WORD = /ट्रेड(?:र्स|र|िंग)|होलसेल|सप्लाय|एजेंसी|डिस्ट्रीब्यूटर|थोक|ಟ್ರೇಡ(?:ರ್ಸ್|ರ್|ಿಂಗ್)|ಹೋಲ್[\u200c\u200d]?\s*ಸೇಲ್|ಸಪ್ಲೈ|ಏಜೆನ್ಸಿ|ಸಗಟು|ட்ரேட|டிரேட|সাপ্লা|ট্রেড/u;

/** The amount given, when the message says one; goods aren't money. */
const amountGiven = (text: string) => amountInWords(text.normalize("NFC").replace(GOODS_AMOUNT, " "));

/** Rent, wages and the like: money given, but not for a supplier's goods, whoever is named beside it. */
const OTHER_SPENDING =
  /(?<![\p{L}\p{M}])(?:kira+ya|bha+da|rent|salary|tankh?wah?|paga+r|wages?|majduri|bijli|electricity|recharge|petrol|diesel|tempo|auto|chai|chanda|donation|किराया|भाड़ा|तनख्वाह|पगार|मजदूरी|बिजली|चाय|ಬಾಡಿಗೆ|ಸಂಬಳ|ಕರೆಂಟ್)(?![\p{L}\p{M}])/iu;

/** Words that name nobody and nothing: with only these around it, "cash de diya" is about what Munshi just asked. */
const FILLER = new Set(
  (
    "nahi nahin nahii nai na no nope haan han ha haa ji yes yeah are arre arey bhai main maine mene mai humne hamne hum i we ive have already just pehle pahle pehele hi to toh abhi aaj kal subah shaam sham raat parso " +
    "ko unko usko unhe use inko isko them him her it that woh wo vo ye yeh se me mein de kar karke ke ka ki kiya kiye ho gaya gaye gayi hai hain tha the thi sab poora pura full all khud haath hath myself in by on with through " +
    "apne mere my own g google phone pe today yesterday morning now beda illa naanu nane naane avrige avarige ivattu ninne aagle " +
    "नहीं नही ना हाँ हां जी मैंने मैने हमने मैं पहले ही तो अभी आज कल उनको उसको उन्हें को से में दे कर किया हो गया गई है हैं था थे थी सब पूरा खुद " +
    "ಇಲ್ಲ ಬೇಡ ನಾನು ನಾನೇ ಅವರಿಗೆ ಈಗ ಆಗಲೇ ಇವತ್ತು ನಿನ್ನೆ"
  ).split(" "),
);
const namesNothingElse = (text: string, known: ReadonlySet<string> = FILLER) =>
  (text.normalize("NFC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).every(
    (w) => /^\d+$/.test(w) || FILLER.has(w) || known.has(w) || MONEY.test(w) || GAVE.some((p) => p.test(w)) || GAVE_TO.some((p) => p.test(w)),
  );
/** What else belongs to telling Munshi of a payment: who it went to, "likh do", "ab kitna baaki hai?". */
const ALONGSIDE = "supplier suppliers wholesaler wholesalers distributor wale wala likh likho likhna lo do note entry record karo please kitna kitne baaki baki dena bacha total ge ku eshtu ide how much is left still owe do".split(" ");

type Named = { name: string };

/** "Sharma ko 500 diye": owners shorten "Sharma Traders". Too loose for routing, but enough beside money given. */
function shortNameIn(text: string, suppliers: Named[]): boolean {
  const words = new Set(normalise(text).split(" "));
  return suppliers.some((s) => {
    const first = normalise(s.name).split(" ")[0] ?? "";
    return first.length >= 4 && words.has(first);
  });
}

const namesSupplier = (text: string, mentions: Mention[], suppliers: Named[]) => onlyAboutSupplier(text, mentions) || shortNameIn(text, suppliers) || TRADE_WORD.test(text.normalize("NFC"));

type Outcome = { tool: string; status: unknown };

/** What the tools answered in the exchange before the owner's latest message. */
function lastExchange(messages: ModelMessage[]): Outcome[] {
  let owner = messages.length - 1;
  while (owner >= 0 && messages[owner]!.role !== "user") owner--;
  let start = owner - 1;
  while (start >= 0 && messages[start]!.role !== "user") start--;
  return messages.slice(Math.max(start, 0), Math.max(owner, 0)).flatMap((m) =>
    m.role === "tool"
      ? m.content.flatMap((p) =>
          p.type === "tool-result" && p.toolName !== "handOff" ? [{ tool: p.toolName, status: p.output.type === "json" ? (p.output.value as { status?: unknown } | null)?.status : undefined }] : [],
        )
      : [],
  );
}

/** What recordSupplierPayment asks the owner before it saves anything. */
const ASKED_FIRST = new Set<unknown>(["possible_repeat", "ambiguous_supplier"]);

/** "Sharma Traders ko cash de diya", "Kitna diya?", "500": the amount alone, for what was just told. */
function answersHowMuch(messages: ModelMessage[], suppliers: Named[]): boolean {
  const text = lastOwnerText(messages);
  if (amountGiven(text) === null || !namesNothingElse(text) || NOT_GIVEN.test(text) || !lastQuestion(messages)) return false;
  if (lastExchange(messages).some((o) => o.tool === "recordSupplierPayment")) return false;
  const told = lastOwnerText(messages.slice(0, messages.map((m) => m.role).lastIndexOf("user")));
  return amountGiven(told) === null && saysMoneyGiven(told, true) && !OTHER_SPENDING.test(told) && namesSupplier(told, [], suppliers);
}

/**
 * True when the owner's latest message says they have already given a supplier money, or answers
 * what Munshi asked about such a payment ("haan, naya hai").
 */
export function alreadyPaidSupplier(messages: ModelMessage[], mentions: Mention[], suppliers: Named[]): boolean {
  const text = lastOwnerText(messages);
  if (!text || mentions.some((m) => m.customers.length > 0) || OTHER_SPENDING.test(text)) return false;
  const before = lastExchange(messages);
  if (saysMoneyGiven(text) && namesSupplier(text, mentions, suppliers)) return true;
  if (answersHowMuch(messages, suppliers)) return true;
  // After "₹500 bhejun?", "nahi, cash de diya" names nobody: it is about the supplier just asked about.
  if (namesNothingElse(text) && saysMoneyGiven(text, true)) {
    // Munshi sent a payment page or a transfer: "payment kar diya" is about that, unless it was cash.
    if (before.some((o) => o.tool === "paySupplier")) return saysByHand(text);
    if (before.some((o) => o.tool === "supplierDues" || o.tool === "placeSupplierOrder")) return true;
    if (before.some((o) => o.tool === "recordSupplierPayment") && saysMoneyGiven(text)) return true;
  }
  const last = before.at(-1);
  return last?.tool === "recordSupplierPayment" && ASKED_FIRST.has(last.status) && text.trim().split(/\s+/).length <= 6 && !PAY_TOO.test(text);
}

/**
 * True when that message says everything needed to save it: a supplier, an amount, and that it was
 * given. The tool is then required: left to the model, real Sarvam once answered "Sharma ko 500
 * diye" with "record kar diya gaya hai" and saved nothing, and once with an empty reply.
 */
export function savesAtOnce(messages: ModelMessage[], mentions: Mention[], suppliers: Named[]): boolean {
  const text = lastOwnerText(messages);
  if (!alreadyPaidSupplier(messages, mentions, suppliers) || amountGiven(text) === null) return false;
  return (saysMoneyGiven(text) && namesSupplier(text, mentions, suppliers)) || answersHowMuch(messages, suppliers);
}

/**
 * True when that message is about the payment and nothing else, so once it is saved there is only a
 * reply to write. Given tools, real Sarvam went back to "Rava 25 kg bik gaya" from earlier in the
 * chat and did it again.
 */
export function onlyThatPayment(messages: ModelMessage[], suppliers: Named[]): boolean {
  return namesNothingElse(lastOwnerText(messages), new Set([...ALONGSIDE, ...suppliers.flatMap((s) => normalise(s.name).split(" "))]));
}

/** Until it is saved, the model can save it or put an earlier entry right, and nothing else. */
export const SAVING_TOOLS: readonly ToolName[] = ["recordSupplierPayment", "correctEntry"];

/** Read last by the model while that payment has no entry yet. */
export const ALREADY_PAID_NOTE =
  "The owner's latest message is about money they have ALREADY given a supplier themselves. It isn't a request to pay. Save it with recordSupplierPayment before answering anything else, unless that tool has already asked something; if you don't know the amount, ask how much they gave. Never offer to pay or send it.";

/** The same, with the amount when Munshi had just asked about one: "₹500 bhejun?", "nahi, cash de diya". */
export function alreadyPaidNote(messages: ModelMessage[]): string {
  const text = lastOwnerText(messages);
  const asked = amountGiven(text) === null && namesNothingElse(text) ? lastQuestion(messages)?.amount : null;
  return asked ? `${ALREADY_PAID_NOTE} You had just asked them about ${formatINR(rupeesToPaise(asked))}: unless they say another amount, that is how much they gave, so don't ask.` : ALREADY_PAID_NOTE;
}
