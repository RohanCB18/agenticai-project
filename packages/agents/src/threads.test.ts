import type { ModelMessage } from "ai";
import { describe, expect, it } from "vitest";
import { approvalResponse, closePendingApprovals, forgetOldToolResults, ownerWasAskedAboutRepeat, pendingApprovals, toolOutputs, trimThread, withoutOldSlips } from "./threads";

const asked: ModelMessage[] = [
  { role: "user", content: "Ramesh ko link bhejo" },
  {
    role: "assistant",
    content: [
      { type: "tool-call", toolCallId: "call_1", toolName: "sendPaymentLink", input: { customer: "Ramesh" } },
      { type: "tool-approval-request", approvalId: "appr_1", toolCallId: "call_1" },
    ],
  },
];

describe("threads", () => {
  it("finds the unanswered approval with its tool input", () => {
    expect(pendingApprovals(asked)).toEqual([{ approvalId: "appr_1", toolCallId: "call_1", toolName: "sendPaymentLink", input: { customer: "Ramesh" } }]);
  });

  it("keeps the amount the code put on the request, for the owner's button", () => {
    const withAmount: ModelMessage[] = [asked[0]!, { ...asked[1]!, content: [(asked[1]!.content as never[])[0]!, { type: "tool-approval-request", approvalId: "appr_1", toolCallId: "call_1", reason: "₹650 (full balance)" }] } as ModelMessage];
    expect(pendingApprovals(withAmount)[0]).toMatchObject({ toolName: "sendPaymentLink", reason: "₹650 (full balance)" });
  });

  it("treats an answered approval as done", () => {
    expect(pendingApprovals([...asked, approvalResponse("appr_1", true)])).toEqual([]);
  });

  it("denies approvals the owner moved on from, with a result for the tool call", () => {
    const closed = closePendingApprovals(asked);
    expect(closed.at(-1)).toMatchObject({
      role: "tool",
      content: [
        { type: "tool-approval-response", approvalId: "appr_1", approved: false },
        { type: "tool-result", toolCallId: "call_1", toolName: "sendPaymentLink", output: { type: "execution-denied" } },
      ],
    });
    expect(pendingApprovals(closed)).toEqual([]);
    expect(closePendingApprovals(closed)).toBe(closed);
  });

  it("finds a tool's output in response messages", () => {
    const response: ModelMessage[] = [
      {
        role: "tool",
        content: [
          { type: "tool-result", toolCallId: "call_1", toolName: "sendPaymentLink", output: { type: "json", value: { status: "sent", url: "https://pay" } } },
          { type: "tool-result", toolCallId: "call_2", toolName: "getBalances", output: { type: "json", value: { total: "₹1" } } },
        ],
      },
      { role: "assistant", content: "Link bhej diya" },
    ];
    expect(toolOutputs(response, "sendPaymentLink")).toEqual([{ status: "sent", url: "https://pay" }]);
    expect(toolOutputs(asked, "sendPaymentLink")).toEqual([]);
  });

  it("blanks tool results from earlier turns but keeps this turn's", () => {
    const stock = (value: number): ModelMessage => ({
      role: "tool",
      content: [{ type: "tool-result", toolCallId: `call_${value}`, toolName: "getStock", output: { type: "json", value: { rice: value } } }],
    });
    const call = (value: number): ModelMessage => ({
      role: "assistant",
      content: [{ type: "tool-call", toolCallId: `call_${value}`, toolName: "getStock", input: {} }],
    });
    const thread: ModelMessage[] = [
      { role: "user", content: "stock kitna hai?" },
      call(25),
      stock(25),
      { role: "assistant", content: "Rice 25 kg" },
      { role: "user", content: "stock kitna hai?" },
      call(50),
      stock(50),
    ];

    const seen = forgetOldToolResults(thread);
    const blanked = (seen[2] as { content: { output: unknown }[] }).content[0]!.output;
    expect(blanked).toEqual({ type: "text", value: expect.stringContaining("no longer current") });
    expect(seen[1]).toBe(thread[1]); // the call and its input stay
    expect(seen[6]).toBe(thread[6]); // this turn's result is untouched
    expect(JSON.stringify(thread[2])).toContain("25"); // the saved thread keeps the real value
  });

  it("keeps a repeat question readable, and knows when the owner answered it", () => {
    const question = { status: "possible_repeat", customer: "Fatima", amount: "₹200" };
    const thread: ModelMessage[] = [
      { role: "user", content: "Fatima ne 200 diye" },
      { role: "tool", content: [{ type: "tool-result", toolCallId: "p1", toolName: "recordPayment", output: { type: "json", value: question } }] },
      { role: "assistant", content: "Abhi 200 likha tha. Naya hai?" },
      { role: "user", content: "Haan naya hai" },
    ];
    expect((forgetOldToolResults(thread)[1] as { content: { output: unknown }[] }).content[0]!.output).toEqual({ type: "json", value: question });
    expect(ownerWasAskedAboutRepeat(thread, "Fatima", "₹200")).toBe(true);
    expect(ownerWasAskedAboutRepeat(thread, "Fatima", "₹300")).toBe(false);
    // Asked, but the owner hasn't answered yet.
    expect(ownerWasAskedAboutRepeat(thread.slice(0, 3), "Fatima", "₹200")).toBe(false);
  });

  it("says an old order is settled, not to be called again", () => {
    const result = (toolName: string): ModelMessage => ({ role: "tool", content: [{ type: "tool-result", toolCallId: "o", toolName, output: { type: "json", value: { status: "ordered" } } }] });
    const seen = forgetOldToolResults([{ role: "user", content: "haan" }, result("placeSupplierOrder"), result("getStock"), { role: "user", content: "nahi, baad mein" }]);
    expect(JSON.stringify(seen[1])).toContain("Never do it again");
    expect(JSON.stringify(seen[2])).toContain("Call the tool again");
  });

  it("doesn't show the model its old slips to copy", () => {
    const quote: ModelMessage[] = [
      { role: "assistant", content: [{ type: "reasoning", text: "thinking" }, { type: "text", text: "\n" }, { type: "tool-call", toolCallId: "q", toolName: "askSupplierQuote", input: {} }] },
      { role: "tool", content: [{ type: "tool-result", toolCallId: "q", toolName: "askSupplierQuote", output: { type: "json", value: { status: "quoted" } } }] },
    ];
    const thread: ModelMessage[] = [
      { role: "user", content: "Colgate 20 piece mangwao" },
      { role: "assistant", content: "Colgate 20 piece ₹1,780 quote diyeche. Order karun?" }, // Bengali in a Hindi reply
      { role: "user", content: "ರಮೇಶ್ ಎಷ್ಟು ಬಾಕಿ?" },
      { role: "assistant", content: "ರಮೇಶ್ 450 ಬಾಕಿ ಇದೆ." },
      { role: "user", content: "Order madi" },
      { role: "assistant", content: "Order aagide, indu barutte." }, // Kannada answered in Kannada
      { role: "user", content: "50 kg chawal mangwao" },
      ...quote,
      { role: "assistant", content: "Rice 50 kg ₹2,500. Order karun?" },
      { role: "user", content: "haan" },
      { role: "assistant", content: "Order aagide. Iga ₹2,500 pay karun?" },
      { role: "user", content: "haan" },
      { role: "assistant", content: "Payment karne ke liye yahan tool nahi hai." },
      { role: "user", content: "haan" },
    ];
    expect(withoutOldSlips(thread)).toEqual([
      ...thread.slice(2, 7),
      { role: "assistant", content: [{ type: "tool-call", toolCallId: "q", toolName: "askSupplierQuote", input: {} }] },
      ...thread.slice(8, 12), // the question being answered stays, whatever its language
      thread.at(-1),
    ]);
    expect(withoutOldSlips(thread.slice(-1))).toEqual(thread.slice(-1));
  });

  it("shows the model only the recent exchanges, and all of this turn", () => {
    const old: ModelMessage[] = Array.from({ length: 20 }, (_, i) => [{ role: "user" as const, content: `q${i}` }, { role: "assistant" as const, content: `a${i}` }]).flat();
    const turn: ModelMessage[] = [{ role: "user", content: "now" }, { role: "assistant", content: [{ type: "reasoning", text: "kept" }, { type: "tool-call", toolCallId: "t", toolName: "getStock", input: {} }] }];
    const seen = withoutOldSlips([...old, ...turn]);
    expect(seen[0]).toEqual({ role: "user", content: "q14" });
    expect(seen.slice(-2)).toEqual(turn);
  });

  it("trims long threads at an owner message", () => {
    const long: ModelMessage[] = Array.from({ length: 30 }, (_, i) => [
      { role: "user" as const, content: `q${i}` },
      { role: "assistant" as const, content: `a${i}` },
    ]).flat();
    const trimmed = trimThread(long, 9);
    expect(trimmed[0]).toEqual({ role: "user", content: "q26" });
    expect(trimmed).toHaveLength(8);
    expect(trimThread(asked, 40)).toBe(asked);
  });
});
