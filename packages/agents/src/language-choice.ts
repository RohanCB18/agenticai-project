import type { KhataStore } from "./store";

// The owner's standing choice of reply language, kept by code rather than left to the model.
// Live, 19 Dec 2026: the shop's memory held both "talk in any language" and "wants the assistant to
// talk in Kannada only", so when the owner said "you can reply in any language now", Munshi
// answered that it would reply only in Kannada. One fact in a fixed wording now holds the latest
// choice, and it wins over anything else remembered about languages.

/** "any": match each message. Otherwise the one language to always reply in, in English ("Kannada"). */
export type LanguageChoice = "any" | string;

const LANGUAGES: Record<string, string[]> = {
  English: ["english", "angrezi", "अंग्रेजी", "अंग्रेज़ी", "इंग्लिश", "ಇಂಗ್ಲಿಷ್", "ಇಂಗ್ಲೀಷ್"],
  Hindi: ["hindi", "हिंदी", "हिन्दी", "ಹಿಂದಿ"],
  Kannada: ["kannada", "ಕನ್ನಡ", "कन्नड़", "कन्नड"],
  Tamil: ["tamil", "தமிழ்", "तमिल", "ತಮಿಳು"],
  Telugu: ["telugu", "తెలుగు", "तेलुगु", "ತೆಲುಗು"],
  Bengali: ["bengali", "bangla", "বাংলা"],
  Malayalam: ["malayalam", "മലയാളം"],
  Marathi: ["marathi", "मराठी"],
  Gujarati: ["gujarati", "ગુજરાતી"],
  Punjabi: ["punjabi", "ਪੰਜਾਬੀ"],
};

/** Words about Munshi's own talking. "Message" isn't one: that is about how to write to a customer. */
const TALK = /\b(talk|speak|reply|replies|respond|answer|baat|bolo|bolna|boliye|jawab|jawaab|mata+di|uttara)\b|बात|बोल|जवाब|ಮಾತಾಡ|ಮಾತನಾಡ|ಉತ್ತರ/;
const STANDING = /\b(only|always|from now on|sirf|hamesha|ab ?se|matra|maatra|yavagalu|innu munde)\b|सिर्फ|केवल|हमेशा|अब से|ಮಾತ್ರ|ಯಾವಾಗಲೂ|ಇನ್ನು ಮುಂದೆ/;
const ANY = /\b(any|whatever|whichever|every|all) languages?\b|\b(kisi bhi|koi bhi|jis bhi|yaava|yava) (bhasha|bhashe|language)|(किसी भी|कोई भी) भाषा|ಯಾವ(ುದೇ)? ಭಾಷೆ/;
const NOT = /\b(don'?t|do not|stop|not|no longer|mat|nahi|nahin|beda)\b|मत|नहीं|ಬೇಡ/;

/**
 * The lasting choice of reply language in the owner's message, or null when there isn't a clear
 * one. "Reply in Hindi" without "only" or "from now on" is about this reply, so it isn't kept.
 */
export function languageChoice(text: string): LanguageChoice | null {
  const t = text.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
  if (t.length > 200 || !TALK.test(t)) return null;
  const refused = NOT.test(t);
  if (ANY.test(t)) return refused ? null : "any";
  const named = Object.keys(LANGUAGES).filter((name) => LANGUAGES[name]!.some((word) => t.includes(word)));
  if (named.length !== 1 || !STANDING.test(t)) return null;
  return refused ? "any" : named[0]!; // "don't reply only in Kannada" lifts the choice
}

const PREFIX = "Reply language: ";
const ANY_FACT = `${PREFIX}any, the same as each message.`;
const factFor = (choice: LanguageChoice) => (choice === "any" ? ANY_FACT : `${PREFIX}${choice} only.`);

/** Whether a remembered fact is the one this file keeps, which the learning model must not rewrite. */
export const isLanguageChoiceFact = (fact: string) => fact.startsWith(PREFIX);

/** The choice in force: the one made in this message (saved here, replacing the last), or the one on record. */
export async function standingLanguage(store: KhataStore, ownerText: string | null | undefined, aboutCustomer: boolean): Promise<LanguageChoice | null> {
  const kept = (await store.memories(null)).filter((m) => isLanguageChoiceFact(m.fact));
  // "Ramesh se hamesha Hindi mein baat karna" is about Ramesh, not about Munshi's replies.
  const made = ownerText && !aboutCustomer ? languageChoice(ownerText) : null;
  if (!made) {
    const fact = kept.at(-1)?.fact;
    if (!fact) return null;
    return fact === ANY_FACT ? "any" : fact.slice(PREFIX.length).replace(/ only\.$/, "");
  }
  const same = kept.find((m) => m.fact === factFor(made));
  if (!same) await store.remember({ fact: factFor(made) });
  for (const m of kept) if (m !== same) await store.forget(m.id);
  return made;
}

/** What the model reads last about the language of its reply, given the owner's choice. */
export function chosenLanguageRule(choice: LanguageChoice, messageRule: string | null): string {
  if (choice === "any") {
    return [
      messageRule,
      "The owner's current choice is that you may reply in any language: match each message. This replaces any earlier wish, remembered or in the chat, for one language only, so never say you will reply in only one. Never mix two languages in one reply.",
    ]
      .filter(Boolean)
      .join(" ");
  }
  return `The owner's current choice is ${choice}: reply only in ${choice}${choice === "English" ? "" : ", in its own script"}, every time, whatever language this message is in and whatever else is remembered about languages. Never mix two languages in one reply.`;
}
