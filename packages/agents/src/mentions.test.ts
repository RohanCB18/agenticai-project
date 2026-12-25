import { describe, expect, it } from "vitest";
import { findMentions, mentionsHint, mentionsNote, onlyAboutSupplier } from "./mentions";

const customers = [
  { name: "Ramesh", aliases: ["ರಮೇಶ್"] },
  { name: "Fatima", aliases: [] },
  { name: "Lakshmi", aliases: [] },
];
const products = [
  { name: "Rice", aliases: [] },
  { name: "Sugar", aliases: [] },
  { name: "Sabun", aliases: [] },
];

describe("findMentions", () => {
  it("knows akki is this shop's rice, not a customer", () => {
    expect(findMentions("Akki eshtu ide", customers, products)).toEqual([{ word: "akki", customers: [], products: ["Rice"] }]);
  });

  it("finds customers and products together, in any script", () => {
    const found = findMentions("ರಮೇಶ್ 2 kg sakkare togondru", customers, products);
    expect(found.map((m) => [m.customers, m.products])).toEqual([
      [["Ramesh"], []],
      [[], ["Sugar"]],
    ]);
  });

  it("ignores everyday words, numbers and loose prefixes", () => {
    expect(findMentions("Kitna udhaar baaki hai sab ka? 450", customers, products)).toEqual([]);
  });

  it("knows a supplier, so paying them isn't taken for an expense", () => {
    // Live, "Sharma Traders ko 100 rupaye payment kar do" was once saved as a ₹100 expense.
    const suppliers = [{ name: "SHARMA TRADERS", aliases: [] }];
    const found = findMentions("Sharma Traders ko 100 rupaye payment kar do", customers, products, suppliers);
    expect(found.filter((m) => m.suppliers).map((m) => [m.word, m.suppliers])).toEqual([["sharma traders", ["SHARMA TRADERS"]]]);
    expect(mentionsHint(found)).toContain("the supplier SHARMA TRADERS, paid with supplierDues then paySupplier");
  });
});

describe("onlyAboutSupplier", () => {
  const suppliers = [{ name: "SHARMA TRADERS", aliases: [] }];
  it("is true for a supplier alone, not with a customer in the same message", () => {
    const about = (text: string) => onlyAboutSupplier(text, findMentions(text, customers, products, suppliers));
    expect(about("sharma traders ko abhi total kitna dena hai")).toBe(true);
    expect(about("Ramesh ne 200 diye, aur Sharma Traders ko kitna dena hai?")).toBe(false);
    expect(about("Ramesh ka kitna baaki hai?")).toBe(false);
    expect(about("Kitna baaki hai?")).toBe(false);
  });

  it("knows a supplier without a name", () => {
    const about = (text: string) => onlyAboutSupplier(text, findMentions(text, customers, products, suppliers));
    for (const text of ["wholesaler ko kitna dena hai?", "Wholeseller ka kitna baaki hai", "supplier ge eshtu kodbeku?", "होलसेलर को कितना देना है?", "ಹೋಲ್‌ಸೇಲರ್ ಗೆ ಎಷ್ಟು ಕೊಡಬೇಕು?"]) expect(about(text), text).toBe(true);
    expect(about("Ramesh ne supplier ka pata pucha")).toBe(false);
    expect(about("sabka kitna udhaar baaki hai?")).toBe(false);
  });
});

describe("notes from mentions", () => {
  it("say what each word is, and admit doubt", () => {
    const found = [
      { word: "akki", customers: [], products: ["Rice"] },
      { word: "lakshmi", customers: ["Lakshmi"], products: ["Lakshmi Rice"] },
    ];
    expect(mentionsNote(found)).toBe(
      'In this shop\'s records, "akki" is the product Rice; "lakshmi" could be the customer Lakshmi or the product Lakshmi Rice. Go by this unless the owner says otherwise.',
    );
    expect(mentionsHint(found)).toContain('"akki" is the product Rice');
    expect(mentionsNote([])).toBeNull();
  });
});
