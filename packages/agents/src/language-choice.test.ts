import { describe, expect, it } from "vitest";
import { chosenLanguageRule, languageChoice, standingLanguage } from "./language-choice";
import { MemoryStore } from "./testing/memory-store";

describe("languageChoice", () => {
  it.each([
    ["From now on, talk in Kannada only", "Kannada"],
    ["ab se sirf Hindi mein baat karo", "Hindi"],
    ["ಇನ್ನು ಮುಂದೆ ಕನ್ನಡದಲ್ಲಿ ಮಾತ್ರ ಮಾತಾಡಿ", "Kannada"],
    ["अब से सिर्फ हिंदी में बात करो", "Hindi"],
    ["you can reply in any language now", "any"],
    ["From now on, talk in any language.", "any"],
    ["kisi bhi bhasha mein jawab do", "any"],
    ["don't reply only in Kannada", "any"],
  ])("%s → %s", (text, choice) => expect(languageChoice(text)).toBe(choice));

  it.each([
    "Suresh ka kitna baaki hai?",
    "Reply in Hindi", // this reply, not a lasting choice
    "Fatima ko hamesha Hindi mein message karna", // how to write to a customer
    "Hindi mein nahi, hamesha Kannada mein baat karo", // two languages: left to the model
  ])("no lasting choice in: %s", (text) => expect(languageChoice(text)).toBeNull());
});

describe("standingLanguage", () => {
  it("keeps only the latest choice, over older facts that contradict it", async () => {
    const store = new MemoryStore();
    await store.remember({ fact: "The shop owner prefers to be called Munshi and wants the assistant to talk in Kannada only." });
    expect(await standingLanguage(store, "From now on, talk in Kannada only", false)).toBe("Kannada");
    expect(await standingLanguage(store, "Suresh ka kitna baaki hai?", false)).toBe("Kannada");
    expect(await standingLanguage(store, "you can reply in any language now", false)).toBe("any");
    expect(await standingLanguage(store, "you can reply in any language now", false)).toBe("any"); // a second step of the turn
    expect(await standingLanguage(store, "how much does Suresh owe?", false)).toBe("any");
    expect(store.facts.filter((f) => f.fact.startsWith("Reply language:"))).toHaveLength(1);
    expect(store.facts).toHaveLength(2); // the owner's other facts are left alone
  });

  it("ignores a wish about a customer, and is null before any choice", async () => {
    const store = new MemoryStore();
    expect(await standingLanguage(store, "Ramesh se hamesha Hindi mein baat karna", true)).toBeNull();
    expect(store.facts).toHaveLength(0);
  });

  it("tells the model which choice holds", () => {
    expect(chosenLanguageRule("any", "Reply only in English.")).toMatch(/^Reply only in English\. .*any language/);
    expect(chosenLanguageRule("Kannada", "Reply in Hindi.")).not.toContain("Hindi");
  });
});
