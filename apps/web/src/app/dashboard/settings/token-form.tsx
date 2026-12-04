"use client";

import { AnimatePresence, motion } from "motion/react";
import { useActionState, useState } from "react";
import { Check, Copy, KeyRound } from "lucide-react";
import { Alert, button, field } from "@/components/ui/kit";
import { createApiToken, type TokenState } from "./actions";

const label = "flex flex-col gap-1.5 text-sm font-medium";

export function TokenForm({ origin }: { origin: string }) {
  const [state, action, pending] = useActionState<TokenState, FormData>(createApiToken, {});
  const [copied, setCopied] = useState<string | null>(null);

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(text);
    setTimeout(() => setCopied(null), 1500);
  };

  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
        <label className={label}>
          Name
          <input name="name" required maxLength={60} className={field} placeholder="Tally sync" />
        </label>
        <label className={label}>
          Expires
          <select name="expires" defaultValue="90" className={field}>
            <option value="30">In 30 days</option>
            <option value="90">In 90 days</option>
            <option value="365">In a year</option>
            <option value="never">Never</option>
          </select>
        </label>
        <button type="submit" disabled={pending} className={button({ className: "h-[46px] rounded-xl" })}>
          <KeyRound className="size-4" />
          {pending ? "Making…" : "Make token"}
        </button>
      </form>

      {state.error && <Alert>{state.error}</Alert>}

      <AnimatePresence>
        {state.token && (
          <motion.div
            key={state.token}
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            className="flex flex-col gap-3 rounded-xl border border-success/30 bg-success-soft p-4"
          >
            <p className="text-sm font-medium text-success">
              “{state.name}” is ready. Copy it now: Munshi won&apos;t show it again.
            </p>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-lg bg-surface px-3 py-2 font-mono text-xs text-ink ring-1 ring-line">{state.token}</code>
              <button type="button" onClick={() => copy(state.token!)} className={button({ variant: "secondary", size: "sm" })}>
                {copied === state.token ? <Check className="size-4" /> : <Copy className="size-4" />}
                {copied === state.token ? "Copied" : "Copy"}
              </button>
            </div>
            <p className="text-xs text-muted">Try it:</p>
            <code className="block overflow-x-auto rounded-lg bg-[#14121f] px-3 py-2 font-mono text-xs whitespace-nowrap text-white/90">
              curl -H &quot;Authorization: Bearer {state.token.slice(0, 12)}…&quot; {origin}/api/v1/balances
            </code>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
