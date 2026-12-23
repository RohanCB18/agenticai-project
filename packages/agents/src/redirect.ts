import type { LanguageModelV4, LanguageModelV4CallOptions, LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { wrapLanguageModel } from "ai";
import { deskForTool } from "./desks";

// The model sometimes calls a tool its desk doesn't have: the instructions or an earlier result
// name it. The AI SDK answers that with an error, which the owner saw in red ("What you owe the
// supplier failed"). Such a call is turned into a hand-off to the desk that has the tool, before
// anything else sees it, and that desk then makes the call itself with its own rules and approvals.

/** The desk to pass this call to, or null when the call is fine or there is nowhere to pass it. */
function rightDesk(toolName: string, options: LanguageModelV4CallOptions) {
  const offered = new Set((options.tools ?? []).map((t) => t.name));
  return offered.has(toolName) || !offered.has("handOff") ? null : deskForTool(toolName);
}

export function passToRightDesk(model: LanguageModelV4): LanguageModelV4 {
  return wrapLanguageModel({
    model,
    middleware: {
      specificationVersion: "v4",
      wrapGenerate: async ({ doGenerate, params }) => {
        const result = await doGenerate();
        return {
          ...result,
          content: result.content.map((part) => {
            const desk = part.type === "tool-call" ? rightDesk(part.toolName, params) : null;
            return desk && part.type === "tool-call" ? { ...part, toolName: "handOff", input: JSON.stringify({ desk }) } : part;
          }),
        };
      },
      wrapStream: async ({ doStream, params }) => {
        const { stream, ...rest } = await doStream();
        const dropped = new Set<string>(); // inputs being streamed to a tool that isn't here
        return {
          ...rest,
          stream: stream.pipeThrough(
            new TransformStream<LanguageModelV4StreamPart, LanguageModelV4StreamPart>({
              transform(part, controller) {
                if (part.type === "tool-input-start" && rightDesk(part.toolName, params)) {
                  dropped.add(part.id);
                  return;
                }
                if ((part.type === "tool-input-delta" || part.type === "tool-input-end") && dropped.has(part.id)) return;
                const desk = part.type === "tool-call" ? rightDesk(part.toolName, params) : null;
                controller.enqueue(desk && part.type === "tool-call" ? { ...part, toolName: "handOff", input: JSON.stringify({ desk }) } : part);
              },
            }),
          ),
        };
      },
    },
  });
}
