import "server-only";
import { resolveModel } from "@munshi/agents";

/** Whether any language model has a key on this server. */
export const modelConfigured = () => Boolean(process.env.SARVAM_API_KEY || process.env.ANTHROPIC_API_KEY);

/** The model Munshi's agents run on. Throws MissingModelKeyError when no key is set. */
export function configuredModel() {
  return resolveModel(
    {
      sarvamApiKey: process.env.SARVAM_API_KEY,
      anthropicApiKey: process.env.ANTHROPIC_API_KEY,
      fallbackModel: process.env.MUNSHI_FALLBACK_MODEL,
    },
    (error) => console.warn("[munshi] Sarvam failed, falling back to Claude:", error instanceof Error ? error.message : error),
  );
}
