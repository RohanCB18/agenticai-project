import type { LanguageModelV4CallOptions, LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { convertReadableStreamToArray, MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { describe, expect, it } from "vitest";
import { passToRightDesk } from "./redirect";

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};
const call = (id: string, toolName: string): LanguageModelV4StreamPart[] => [
  { type: "tool-input-start", id, toolName },
  { type: "tool-input-delta", id, delta: "{}" },
  { type: "tool-input-end", id },
  { type: "tool-call", toolCallId: id, toolName, input: "{}" },
];
const offer = (...names: string[]) =>
  ({ prompt: [], tools: names.map((name) => ({ type: "function", name, inputSchema: { type: "object" } })) }) as unknown as LanguageModelV4CallOptions;

async function run(parts: LanguageModelV4StreamPart[], options: LanguageModelV4CallOptions) {
  const chunks: LanguageModelV4StreamPart[] = [...parts, { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage }];
  const model = passToRightDesk(new MockLanguageModelV4({ doStream: async () => ({ stream: simulateReadableStream({ chunks }) }) }));
  const { stream } = await model.doStream(options);
  return (await convertReadableStreamToArray(stream)).slice(0, -1);
}

describe("a streamed call to a tool the desk doesn't have", () => {
  it("becomes one clean hand-off to the desk that has it", async () => {
    expect(await run(call("c1", "supplierDues"), offer("getBalances", "handOff"))).toEqual([{ type: "tool-call", toolCallId: "c1", toolName: "handOff", input: '{"desk":"stock"}' }]);
    expect(await run(call("c1", "sendPaymentLink"), offer("getBalances", "handOff"))).toMatchObject([{ toolName: "handOff", input: '{"desk":"collections"}' }]);
  });

  it("leaves other calls alone", async () => {
    const own = call("c1", "getBalances");
    expect(await run(own, offer("getBalances", "handOff"))).toEqual(own);
    // After a hand-off there is no second one, and a made-up tool has no desk.
    const late = call("c1", "supplierDues");
    expect(await run(late, offer("getBalances"))).toEqual(late);
    const madeUp = call("c1", "fly");
    expect(await run(madeUp, offer("getBalances", "handOff"))).toEqual(madeUp);
  });
});
