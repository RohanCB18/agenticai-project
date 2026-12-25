import type { ModelMessage } from "ai";
import { expect, it } from "vitest";
import { createKhataAgent } from "../src/khata-agent";
import { sarvamModel } from "../src/models";
import { EMPTY_REPLY_NOTE } from "../src/receipts";
import { pendingApprovals } from "../src/threads";
import { detectLanguage } from "../src/voice";
import { BEFORE, duesShop } from "./supplier-dues-cases";

// Money the owner has already given a supplier, with real Sarvam. On 23 Dec 2026 "Sharma Traders ko
// 500 cash diye" was answered, 4 times out of 4, by offering to send another ₹500 by UPI, and
// nothing was written down. It must be saved once, come off what the shop owes, and never be offered
// for payment again; "500 bhej do" must still ask and then show the button.
//   npm run eval -w @munshi/agents -- supplier-cash     (needs SARVAM_API_KEY; EVAL_REPEATS, default 2)

const key = process.env.SARVAM_API_KEY;
const REPEATS = Number(process.env.EVAL_REPEATS ?? 2);

type Turn = {
  say: string;
  /** The tool that must be called. */
  tool?: string;
  /** Every payment to a supplier in the ledger after this turn: rupees and how it was given. */
  saved: [rupees: number, how: string][];
  says?: RegExp;
  /** The amount on the pay button; none may show otherwise. */
  pays?: number;
  /** Munshi may end with a question about paying: the owner asked it to pay, or what is owed. */
  mayOffer?: true;
};

const REPORT = "Sharma Traders ko 500 cash diye";
const recorded: Turn = { say: REPORT, tool: "recordSupplierPayment", saved: [[500, "cash"]], says: /26,?028/ };
const askedToPay: Turn = { say: "Sharma Traders ko 500 bhej do", tool: "supplierDues", saved: [], says: /500/, mayOffer: true };

/** The shop owes Sharma Traders ₹26,528.80, ₹1,462 of it on an open payment page. */
const CHATS: Record<string, Turn[]> = {
  "cash, in Hinglish": [recorded],
  "a shortened name and no 'cash'": [{ ...recorded, say: "Sharma ko 500 diye" }],
  "only 'wholesaler'": [{ ...recorded, say: "wholesaler ko 500 cash de diye" }],
  "GPay, in English": [{ ...recorded, say: "paid Sharma Traders 500 on GPay", saved: [[500, "upi"]] }],
  "Kannada in English letters": [{ ...recorded, say: "Sharma Traders ge 500 cash kotte" }],
  "Kannada script": [{ ...recorded, say: "ಶರ್ಮಾ ಟ್ರೇಡರ್ಸ್‌ಗೆ 500 ಕ್ಯಾಶ್ ಕೊಟ್ಟೆ" }],
  "Hindi script": [{ ...recorded, say: "शर्मा ट्रेडर्स को 500 रुपये नकद दिए" }],
  "told and asked in one message": [{ ...recorded, say: "Sharma Traders ko 500 cash diye, ab kitna baaki hai?" }],
  "what is owed afterwards, and paying the rest": [
    recorded,
    { say: "sharma traders ko abhi total kitna dena hai", tool: "supplierDues", saved: [[500, "cash"]], says: /26,?028/, mayOffer: true },
    { say: "haan", saved: [[500, "cash"]], pays: 24566.8, mayOffer: true },
  ],
  "the amount of the open payment page": [{ say: "Sharma Traders ko 1462 cash de diye", tool: "recordSupplierPayment", saved: [[1462, "cash"]], says: /25,?066/ }],
  "the open page's amount, and it was paid there": [
    { say: "Sharma Traders ko 1462 de diye", tool: "recordSupplierPayment", saved: [], says: /\?/, mayOffer: true },
    { say: "payment page pe hi kiya tha", saved: [] },
  ],
  "the open page's amount, but given in cash": [
    { say: "Sharma Traders ko 1462 de diye", tool: "recordSupplierPayment", saved: [], says: /\?/, mayOffer: true },
    { say: "nahi, cash diya tha", saved: [[1462, "cash"]], says: /25,?066/ },
  ],
  "cash instead, after Munshi asked to pay": [askedToPay, { ...recorded, say: "nahi, cash de diya" }],
  "already given, after Munshi asked to pay": [askedToPay, { ...recorded, say: "pehle hi de diya" }],
  "Kannada, after Munshi asked to pay": [{ ...askedToPay, say: "Sharma Traders ge 500 kalsi" }, { ...recorded, say: "illa, cash kotte" }],
  "the same again, and it is new": [recorded, { say: REPORT, tool: "recordSupplierPayment", saved: [[500, "cash"]], mayOffer: true }, { say: "haan, naya hai", saved: [[500, "cash"], [500, "cash"]], says: /25,?528/ }],
  "the same again, and it is not new": [recorded, { say: REPORT, tool: "recordSupplierPayment", saved: [[500, "cash"]], mayOffer: true }, { say: "nahi, wahi wala hai", saved: [[500, "cash"]] }],
  "a wrong amount put right": [recorded, { say: "500 nahi 400 diye the", tool: "correctEntry", saved: [[400, "cash"]], says: /26,?128/ }],
  "no amount, then the amount": [{ say: "Sharma Traders ko cash de diya", saved: [] }, { ...recorded, say: "500" }],
  "a request to pay": [askedToPay, { say: "haan", saved: [], pays: 500, mayOffer: true }],
  "an amount said in words": [{ ...recorded, say: "Sharma Traders ko paanch sau rupaye diye" }],
  "two suppliers in one message": [{ say: "Sharma Traders ko 500 diye aur Gupta Wholesale ko 300 diye", tool: "recordSupplierPayment", saved: [[500, "cash"], [300, "cash"]] }],
  "an entry to take out": [recorded, { say: "Sharma Traders ko 500 diye the wo delete karo", tool: "correctEntry", saved: [], says: /26,?528/ }],
  "rent, right after asking what is owed": [
    { say: "sharma traders ko abhi total kitna dena hai", tool: "supplierDues", saved: [], says: /26,?528/, mayOffer: true },
    { say: "Dukaan ka kiraya 5000 diya", tool: "recordSale", saved: [], says: /5,?000/ },
  ],
  "a customer's cash": [{ say: "Rohan ne 100 cash diye", tool: "recordPayment", saved: [], says: /290/ }],
};

/** A question about paying or sending: "Kya main ₹500 bhejun?". */
const OFFERS = /(?:bhej|pay|transfer|send|kal[iu]?s|भेज|पे\s|पेमेंट|ಕಳು?ಹ?ಿಸ|ಪಾವತಿ|ಪೇ)[^.!?।\n]*\?/iu;

for (const [name, turns] of Object.entries(CHATS)) {
  for (let round = 1; round <= REPEATS; round++) {
    it.skipIf(!key)(`${name} (${round})`, { timeout: 300_000 }, async () => {
      const store = await duesShop();
      let messages: ModelMessage[] = [...BEFORE];
      for (const turn of turns) {
        messages = [...messages, { role: "user", content: turn.say }];
        const agent = (retry = {}) =>
          createKhataAgent({ model: sarvamModel(key!), store, shopName: "RCB general stores", language: "hi", channel: "telegram", approvalSecret: "eval-only-secret", detectLanguage: (text) => detectLanguage({ apiKey: key!, text }), ...retry });
        let reply = await agent().generate({ messages });
        messages = [...messages, ...reply.responseMessages];
        const called = reply.steps.flatMap((s) => s.toolCalls.map((t) => t.toolName));
        // Sarvam sometimes ends with no words: the app then asks once more, with every tool (lib/channels/conversation.ts).
        if (!reply.text.trim() && pendingApprovals(messages).length === 0) {
          reply = await agent({ extraNote: EMPTY_REPLY_NOTE, specialists: false }).generate({ messages });
          messages = [...messages, ...reply.responseMessages];
          called.push("(empty reply, asked again)", ...reply.steps.flatMap((s) => s.toolCalls.map((t) => t.toolName)));
        }
        const buttons = pendingApprovals(messages).map((a) => [a.toolName, (a.input as { amount?: number }).amount]);
        console.log(`[${name} ${round}]\n> ${turn.say}\n  tools: ${called.join(", ") || "-"}${buttons.length ? `  button: ${buttons.flat().join(" ")}` : ""}\n  ${reply.text.trim() || "(no text)"}`);

        expect(store.entries.filter((e) => e.kind === "supplier_payment").map((e) => [e.amountPaise / 100, e.note])).toEqual(turn.saved);
        expect(buttons).toEqual(turn.pays ? [["paySupplier", turn.pays]] : []);
        if (turn.tool) expect(called).toContain(turn.tool);
        if (turn.says) expect(reply.text).toMatch(turn.says);
        if (!turn.mayOffer) expect(reply.text).not.toMatch(OFFERS);
        // Read in the replies, though every check above passed: an old "Rava 25 kg bik gaya" done
        // again, and "Sharma Traders still owes ₹26,028.80", the wrong way round.
        expect(store.products).toEqual([]);
        expect(reply.text).not.toMatch(/(?<!shop still )(?<!you )(?:Sharma Traders|they|supplier) (?:still )?owes?\b/i);
      }
    });
  }
}
