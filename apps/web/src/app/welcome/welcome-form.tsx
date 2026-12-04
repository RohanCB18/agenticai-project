"use client";

import { useActionState } from "react";
import { Alert, button, field } from "@/components/ui/kit";
import { saveShop, type WelcomeState } from "./actions";

const LANGUAGES = [
  { value: "kn", label: "ಕನ್ನಡ Kannada" },
  { value: "hi", label: "हिन्दी Hindi" },
  { value: "ta", label: "தமிழ் Tamil" },
  { value: "bn", label: "বাংলা Bengali" },
  { value: "en", label: "English" },
];

const label = "flex flex-col gap-1.5 text-sm font-medium";

export function WelcomeForm({ next, shopName, ownerName, language }: { next: string; shopName: string; ownerName: string; language: string }) {
  const [state, action, pending] = useActionState<WelcomeState, FormData>(saveShop, {});
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next} />
      <label className={label}>
        Shop name
        <input name="shopName" required maxLength={120} defaultValue={shopName} autoFocus className={field} placeholder="Lakshmi General Stores" />
      </label>
      <label className={label}>
        Your name
        <input name="ownerName" maxLength={120} defaultValue={ownerName} autoComplete="name" className={field} placeholder="Lakshmi" />
      </label>
      <label className={label}>
        Language Munshi should speak
        <select name="preferredLanguage" defaultValue={language} className={field}>
          {LANGUAGES.map((l) => (
            <option key={l.value} value={l.value}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
      {state.error && <Alert>{state.error}</Alert>}
      <button type="submit" disabled={pending} className={button({ size: "lg", className: "mt-1 w-full rounded-xl" })}>
        {pending ? "Saving…" : "Open my khata"}
      </button>
    </form>
  );
}
