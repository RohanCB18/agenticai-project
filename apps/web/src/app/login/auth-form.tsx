"use client";

import { AnimatePresence, motion } from "motion/react";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Mail } from "lucide-react";
import { Alert, button, field } from "@/components/ui/kit";
import { cn } from "@/lib/utils";
import { sendEmailCode, signIn, signInWithProvider, signUp, verifyEmailCode, type AuthState } from "./actions";

const LANGUAGES = [
  { value: "kn", label: "ಕನ್ನಡ Kannada" },
  { value: "hi", label: "हिन्दी Hindi" },
  { value: "ta", label: "தமிழ் Tamil" },
  { value: "bn", label: "বাংলা Bengali" },
  { value: "en", label: "English" },
];

const MODES = [
  { id: "signin", label: "Password" },
  { id: "code", label: "Email link" },
  { id: "signup", label: "New shop" },
] as const;
type Mode = (typeof MODES)[number]["id"];

const label = "flex flex-col gap-1.5 text-sm font-medium";

export function AuthForm({ next, initialError }: { next?: string; initialError?: string }) {
  const [mode, setMode] = useState<Mode>("signin");

  return (
    <div className="flex flex-col gap-5">
      {initialError && <Alert>{initialError}</Alert>}

      <div className="grid grid-cols-2 gap-2">
        <ProviderButton provider="google" next={next} />
        <ProviderButton provider="github" next={next} />
      </div>

      <div className="flex items-center gap-3 text-xs text-muted">
        <span className="h-px flex-1 bg-line" />
        or with your email
        <span className="h-px flex-1 bg-line" />
      </div>

      <div role="tablist" aria-label="How to sign in" className="grid grid-cols-3 rounded-xl border border-line bg-surface p-1 shadow-card">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={mode === m.id}
            onClick={() => setMode(m.id)}
            className={cn("relative rounded-lg py-2 text-sm font-medium transition-colors", mode === m.id ? "text-on-accent" : "text-muted hover:text-ink")}
          >
            {mode === m.id && (
              <motion.span layoutId="auth-tab" className="absolute inset-0 rounded-lg bg-accent shadow-glow" transition={{ type: "spring", stiffness: 500, damping: 36 }} />
            )}
            <span className="relative">{m.label}</span>
          </button>
        ))}
      </div>

      {mode === "code" ? <CodeForm next={next} /> : <PasswordForm key={mode} mode={mode} next={next} onSwitch={setMode} />}
    </div>
  );
}

function ProviderButton({ provider, next }: { provider: "google" | "github"; next?: string }) {
  return (
    <form action={signInWithProvider}>
      <input type="hidden" name="provider" value={provider} />
      <input type="hidden" name="next" value={next ?? ""} />
      <ProviderSubmit provider={provider} />
    </form>
  );
}

function ProviderSubmit({ provider }: { provider: "google" | "github" }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={button({ variant: "secondary", size: "lg", className: "w-full rounded-xl" })}>
      {provider === "google" ? <GoogleMark /> : <GitHubMark />}
      {pending ? "Opening…" : provider === "google" ? "Google" : "GitHub"}
    </button>
  );
}

function ErrorLine({ error }: { error?: string }) {
  return (
    <AnimatePresence>
      {error && (
        <motion.div key={error} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: [0, -6, 6, -3, 0] }} exit={{ opacity: 0 }} transition={{ duration: 0.4 }}>
          <Alert>{error}</Alert>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function PasswordForm({ mode, next, onSwitch }: { mode: "signin" | "signup"; next?: string; onSwitch: (m: Mode) => void }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(mode === "signin" ? signIn : signUp, {});

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next ?? ""} />
      {mode === "signup" && (
        <motion.div
          className="flex flex-col gap-4 overflow-hidden"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          transition={{ type: "spring", stiffness: 380, damping: 34 }}
        >
          <label className={label}>
            Shop name
            <input id="shopName" name="shopName" required className={field} placeholder="Lakshmi General Stores" />
          </label>
          <label className={label}>
            Language Munshi should speak
            <select id="preferredLanguage" name="preferredLanguage" defaultValue="kn" className={field}>
              {LANGUAGES.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
        </motion.div>
      )}
      <label className={label}>
        Email
        <input id="email" name="email" type="email" autoComplete="email" required className={field} placeholder="you@yourshop.in" />
      </label>
      <label className={label}>
        Password
        <input
          id="password"
          name="password"
          type="password"
          autoComplete={mode === "signin" ? "current-password" : "new-password"}
          minLength={8}
          required
          className={field}
          placeholder="At least 8 characters"
        />
      </label>

      <ErrorLine error={state.error} />

      <button type="submit" disabled={pending} className={button({ size: "lg", className: "mt-1 w-full rounded-xl" })}>
        {pending ? "Please wait…" : mode === "signin" ? "Sign in" : "Create shop account"}
      </button>

      <button
        type="button"
        onClick={() => onSwitch(mode === "signin" ? "signup" : "signin")}
        className="text-sm text-muted underline-offset-4 hover:text-ink hover:underline"
      >
        {mode === "signin" ? "New shop? Create an account" : "Already have an account? Sign in"}
      </button>
    </form>
  );
}

/**
 * Step one: email me a sign-in link. Step two: tap it. The link is what the email always has;
 * a 6-digit code only appears once the email template is changed (that needs our own SMTP), so
 * typing a code stays tucked away. A new email gets a new account.
 */
function CodeForm({ next }: { next?: string }) {
  const [sent, sendAction, sending] = useActionState<AuthState, FormData>(sendEmailCode, {});
  const [verified, verifyAction, verifying] = useActionState<AuthState, FormData>(verifyEmailCode, {});
  const [editing, setEditing] = useState(false);
  // Open straight away if a typed code was wrong, so the owner sees why.
  const [typing, setTyping] = useState(false);
  const sentTo = sent.codeSentTo;

  if (!sentTo || editing) {
    return (
      <form action={sendAction} onSubmit={() => setEditing(false)} className="flex flex-col gap-4">
        <input type="hidden" name="next" value={next ?? ""} />
        <label className={label}>
          Email
          <input name="email" type="email" autoComplete="email" required defaultValue={sentTo} className={field} placeholder="you@yourshop.in" />
        </label>
        <ErrorLine error={sent.error} />
        <button type="submit" disabled={sending} className={button({ size: "lg", className: "mt-1 w-full rounded-xl" })}>
          <Mail className="size-4" />
          {sending ? "Sending…" : "Email me a sign-in link"}
        </button>
        <p className="text-center text-xs text-muted">No password needed. A new email gets a new shop account.</p>
      </form>
    );
  }

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-4">
      <div className="flex gap-3 rounded-xl bg-accent-soft px-4 py-3.5 text-sm text-ink">
        <Mail className="mt-0.5 size-5 shrink-0 text-accent" />
        <div className="flex flex-col gap-1">
          <p>
            Check <span className="font-semibold">{sentTo}</span> and tap <span className="font-semibold">Log In</span> in the email from Munshi.
          </p>
          <p className="text-muted">Open it on this same phone or computer, in this browser. Not there? Look in Spam.</p>
        </div>
      </div>

      {typing || verified.error ? (
        <motion.form
          action={verifyAction}
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          className="flex flex-col gap-4 overflow-hidden"
        >
          <input type="hidden" name="next" value={next ?? ""} />
          <input type="hidden" name="email" value={sentTo} />
          <label className={label}>
            Code from the email
            <input
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6,10}"
              maxLength={10}
              required
              autoFocus
              className={cn(field, "text-center font-mono text-2xl tracking-[0.5em]")}
              placeholder="••••••"
            />
          </label>
          <ErrorLine error={verified.error} />
          <button type="submit" disabled={verifying} className={button({ size: "lg", className: "w-full rounded-xl" })}>
            {verifying ? "Checking…" : "Verify and sign in"}
          </button>
        </motion.form>
      ) : (
        <button type="button" onClick={() => setTyping(true)} className="text-sm text-muted underline-offset-4 hover:text-ink hover:underline">
          Email shows a 6-digit code instead? Type it here
        </button>
      )}

      <div className="flex justify-between border-t border-line pt-4 text-sm">
        <button type="button" onClick={() => setEditing(true)} className="text-muted underline-offset-4 hover:text-ink hover:underline">
          Use a different email
        </button>
        <form action={sendAction}>
          <input type="hidden" name="next" value={next ?? ""} />
          <input type="hidden" name="email" value={sentTo} />
          <button type="submit" disabled={sending} className="text-accent underline-offset-4 hover:underline">
            {sending ? "Sending…" : "Send it again"}
          </button>
        </form>
      </div>
    </motion.div>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-[18px]" aria-hidden>
      <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.56-5.17 3.56-8.81Z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.92l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.13 0-5.77-2.11-6.72-4.95H1.27v3.1A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.28 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.28v-3.1H1.27A12 12 0 0 0 0 12c0 1.94.46 3.77 1.27 5.38l4.01-3.1Z" />
      <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.27 6.62l4.01 3.1C6.23 6.88 8.87 4.77 12 4.77Z" />
    </svg>
  );
}

function GitHubMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-[18px]" fill="currentColor" aria-hidden>
      <path d="M12 .3a12 12 0 0 0-3.79 23.39c.6.11.82-.26.82-.58v-2.03c-3.34.73-4.04-1.61-4.04-1.61-.55-1.39-1.33-1.76-1.33-1.76-1.09-.74.08-.73.08-.73 1.2.09 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.5 1 .1-.78.42-1.31.76-1.61-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.13-.3-.54-1.52.11-3.18 0 0 1-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.28-1.55 3.29-1.23 3.29-1.23.65 1.66.24 2.88.12 3.18.77.84 1.23 1.91 1.23 3.22 0 4.61-2.81 5.63-5.48 5.92.43.37.81 1.1.81 2.22v3.29c0 .32.22.7.83.58A12 12 0 0 0 12 .3Z" />
    </svg>
  );
}
