import { describe, expect, it } from "vitest";
import { agreedAmount, amountInWords, lastOwnerText } from "./amounts";

describe("amountInWords", () => {
  it("reads the amount the owner named, next to a currency word", () => {
    // Live, twice: Munshi asked "poora 3,900 payment karun?" after this.
    expect(amountInWords("Sharma Traders ko 100 rupaye payment kar do")).toBe(100);
    expect(amountInWords("Sharma ko ₹1,500 bhej do")).toBe(1500);
    expect(amountInWords("pay Rs. 250.50 to Gupta")).toBe(250.5);
    expect(amountInWords("शर्मा को 500 रुपये दे दो")).toBe(500);
    expect(amountInWords("Sharma Traders ge 300 ರೂಪಾಯಿ kodu")).toBe(300);
  });

  it("takes a lone number as the amount", () => {
    expect(amountInWords("Sharma ko 500 de do")).toBe(500);
  });

  it("names no amount when there is none, or it can't tell which", () => {
    expect(amountInWords("Sharma Traders ko payment kar do")).toBeNull();
    expect(amountInWords("Sharma Traders 2 orders ka 300 aur 400 de do")).toBeNull();
    // Codes and names aren't amounts: "Traders 100" isn't "rs 100", "ST-2" isn't ₹2.
    expect(amountInWords("ST-2 wala order pay karo")).toBeNull();
    expect(amountInWords("Sharma Traders 100 de do")).toBe(100);
  });
});

describe("lastOwnerText", () => {
  it("is what the owner said last, past Munshi's replies and tool results", () => {
    expect(
      lastOwnerText([
        { role: "user", content: "Sharma Traders ko payment kar do" },
        { role: "assistant", content: "Kitna?" },
        { role: "user", content: [{ type: "text", text: "100 rupaye" }] },
        { role: "assistant", content: [{ type: "text", text: "Theek hai" }] },
      ]),
    ).toBe("100 rupaye");
    expect(lastOwnerText([])).toBe("");
  });
});

describe("agreedAmount", () => {
  const yesTo = (question: string) => agreedAmount([{ role: "user", content: "Sharma Traders ko 100 rupaye payment kar do" }, { role: "assistant", content: question }, { role: "user", content: "haan" }]);

  it("is the amount asked about, not the total mentioned beside it", () => {
    // Both real, 23 Dec 2026: each "haan" brought up a button for ₹3,900.
    expect(yesTo("Sharma Traders ko ₹100 UPI su•••@upi pe jayega. Unka total ₹3,900 baaki hai, Sharma Traders ko ₹100 bhejun?")).toBe(100);
    expect(yesTo("Sharma Traders ko 100 rupaye UPI su•••@upi pe jayenge. Unka 3,900 rupaye baaki hai, kya 100 bhejun?")).toBe(100);
    expect(yesTo("Unka total ₹3,900 baaki hai aur ₹100 UPI pe jayega, bhejun?")).toBe(100);
    expect(yesTo("₹100 (total ₹3,900 mein se) bhejun?")).toBe(100);
    expect(yesTo("₹1,462 page pe pending hai, baaki ₹25,066.80 UPI su•••@upi pe jayega, kya abhi pay karun?")).toBe(25066.8);
  });

  it("reads one amount as before, and the first of two to choose from", () => {
    expect(yesTo("Unka total ₹26,528.80 baaki hai. Sharma Traders ko ₹500 bhejun?")).toBe(500);
    expect(yesTo("Sharma Traders ko 24,566.80 rupaye bhejun, haan ya nahi?")).toBe(24566.8);
    expect(yesTo("₹100 bhejun ya poora ₹3,900?")).toBe(100);
    expect(yesTo("Rava 30 kg ke liye pay karun?")).toBeNull();
    expect(yesTo("Poora payment karun?")).toBeNull();
  });
});
