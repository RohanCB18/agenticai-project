"use client";

// "Onboarding Stepper" by emiralbayrak038, from 21st.dev (https://21st.dev/r/emiralbayrak038/onboarding-stepper).
// Adapted for Munshi: its filling connectors, number-to-tick steps and panels that slide the way you
// are going. The steps are Munshi's own, one form saves them all at the end, and beside it the
// shop's khata gets its name on the cover as the owner types.

import { AnimatePresence, motion, useReducedMotion, type Variants } from "motion/react";
import { type FormEvent, useActionState, useState } from "react";
import { BookOpen, Check, MessageCircle, Store } from "lucide-react";
import { Alert, button, field } from "@/components/ui/kit";
import { cn } from "@/lib/utils";
import { saveShop, type WelcomeState } from "./actions";

const STEPS = ["Your shop", "Language", "First thing"];

/** Each language with how Munshi would answer in it. */
const LANGUAGES = [
  { value: "kn", name: "ಕನ್ನಡ", english: "Kannada", reply: "ಬರೆದಿದೆ. ರಮೇಶ್ ಈಗ 450 ರೂಪಾಯಿ ಕೊಡಬೇಕು." },
  { value: "hi", name: "हिन्दी", english: "Hindi", reply: "लिख दिया। रमेश का अब 450 रुपये बाकी है।" },
  { value: "ta", name: "தமிழ்", english: "Tamil", reply: "எழுதிட்டேன். ரமேஷ் இப்போ 450 ரூபாய் தரணும்." },
  { value: "bn", name: "বাংলা", english: "Bengali", reply: "লিখে রাখলাম। রমেশের এখন ৪৫০ টাকা বাকি।" },
  { value: "en", name: "English", english: "Hinglish works too", reply: "Written down. Ramesh now owes 450 rupees." },
];

const STARTS = [
  { next: "/chat", icon: MessageCircle, title: "Talk to Munshi", body: "Say or type your first entry." },
  { next: "/dashboard/shop", icon: Store, title: "Stock the shelves", body: "Fill the shop with sample goods to try everything." },
  { next: "/dashboard", icon: BookOpen, title: "Open the khata", body: "Look around first, connect Telegram after." },
];

const slide: Variants = {
  enter: (dir: number) => ({ x: dir * 48, opacity: 0 }),
  center: { x: 0, opacity: 1 },
  exit: (dir: number) => ({ x: dir * -48, opacity: 0 }),
};

export function WelcomeForm({ next, ...saved }: { next: string; shopName: string; ownerName: string; language: string }) {
  const [state, action, pending] = useActionState<WelcomeState, FormData>(saveShop, {});
  const [[step, dir], setStep] = useState<[number, number]>([0, 1]);
  const [shopName, setShopName] = useState(saved.shopName);
  const [ownerName, setOwnerName] = useState(saved.ownerName);
  const [language, setLanguage] = useState(saved.language);
  const [start, setStart] = useState(STARTS[0]!.next);
  const [missing, setMissing] = useState(false);
  const last = STEPS.length - 1;
  const spoken = LANGUAGES.find((l) => l.value === language) ?? LANGUAGES[4]!;

  const go = (to: number) => setStep([to, to > step ? 1 : -1]);
  const forward = (event: FormEvent) => {
    if (step === last) return; // the last step really submits
    event.preventDefault();
    if (step === 0 && !shopName.trim()) return setMissing(true);
    go(step + 1);
  };

  return (
    <div className="grid min-h-dvh w-full lg:grid-cols-[1fr_minmax(380px,44%)]">
      <form action={action} onSubmit={forward} noValidate className="mx-auto flex w-full max-w-xl flex-col px-5 py-6 sm:px-8">
        <input type="hidden" name="shopName" value={shopName} />
        <input type="hidden" name="ownerName" value={ownerName} />
        <input type="hidden" name="preferredLanguage" value={language} />
        {/* Someone sent here from a page they were opening goes back to it. */}
        <input type="hidden" name="next" value={next || start} />

        <ol className="flex items-center gap-3" aria-label="Setting up">
          {STEPS.map((label, i) => (
            <li key={label} aria-current={i === step ? "step" : undefined} className={cn("flex items-center gap-3", i < last && "flex-1")}>
              <span
                className={cn(
                  "grid size-8 shrink-0 place-items-center rounded-lg font-bold transition-colors duration-300",
                  i < step ? "bg-success text-white" : i === step ? "bg-bahi text-white" : "bg-paper text-muted",
                )}
              >
                <AnimatePresence mode="popLayout" initial={false}>
                  {i < step ? (
                    <motion.span key="tick" initial={{ scale: 0, rotate: -45 }} animate={{ scale: 1, rotate: 0 }} exit={{ scale: 0 }} transition={{ type: "spring", stiffness: 500, damping: 24 }}>
                      <Check className="size-4" strokeWidth={3} />
                    </motion.span>
                  ) : (
                    <motion.span key="number" initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.4, opacity: 0 }}>
                      {i + 1}
                    </motion.span>
                  )}
                </AnimatePresence>
              </span>
              <span className={cn("whitespace-nowrap", i === step ? "font-medium" : "text-muted max-sm:hidden")}>{label}</span>
              {i < last && (
                <span aria-hidden className="relative h-0.5 min-w-4 flex-1 overflow-hidden rounded-full bg-line">
                  <motion.span className="absolute inset-y-0 left-0 bg-success" initial={false} animate={{ width: i < step ? "100%" : "0%" }} transition={{ duration: 0.4, ease: [0.65, 0, 0.35, 1] }} />
                </span>
              )}
            </li>
          ))}
        </ol>

        <div className="relative my-6 min-h-[300px] flex-1 overflow-x-clip">
          <AnimatePresence mode="wait" initial={false} custom={dir}>
            <motion.div key={step} custom={dir} variants={slide} initial="enter" animate="center" exit="exit" transition={{ duration: 0.2, ease: "easeOut" }}>
              {step === 0 && (
                <div className="flex flex-col gap-5">
                  <h1 className="font-display text-4xl leading-tight font-bold text-balance">What’s written over your shop?</h1>
                  <label className="flex flex-col gap-1.5 font-medium">
                    Shop name
                    <input
                      value={shopName}
                      onChange={(e) => {
                        setShopName(e.target.value);
                        setMissing(false);
                      }}
                      autoFocus
                      maxLength={120}
                      aria-invalid={missing}
                      className={cn(field, "h-13 text-lg", missing && "border-danger ring-4 ring-danger/15")}
                      placeholder="Lakshmi General Stores"
                    />
                    {missing && <span className="font-normal text-danger">Munshi needs a name for the cover.</span>}
                  </label>
                  <label className="flex flex-col gap-1.5 font-medium">
                    <span>
                      Your name <span className="font-normal text-muted">(if you like)</span>
                    </span>
                    <input value={ownerName} onChange={(e) => setOwnerName(e.target.value)} maxLength={120} autoComplete="name" className={cn(field, "h-13 text-lg")} placeholder="Lakshmi" />
                  </label>
                </div>
              )}

              {step === 1 && (
                <fieldset>
                  <legend className="font-display text-4xl leading-tight font-bold text-balance">Which language should Munshi answer in?</legend>
                  <p className="mt-2 text-lg leading-snug text-muted">You can speak any of them. Munshi follows what you say.</p>
                  <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {LANGUAGES.map((l) => (
                      <label key={l.value} className="relative cursor-pointer rounded-xl bg-paper px-4 py-3 has-focus-visible:ring-2 has-focus-visible:ring-accent">
                        <input type="radio" name="languageChoice" checked={language === l.value} onChange={() => setLanguage(l.value)} className="sr-only" />
                        {language === l.value && <motion.span layoutId="language" className="absolute inset-0 rounded-xl bg-accent" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
                        <span className={cn("relative block transition-colors", language === l.value && "text-on-accent")}>
                          <span className="block text-2xl leading-tight font-semibold">{l.name}</span>
                          <span className={cn("text-sm", language !== l.value && "text-muted")}>{l.english}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}

              {step === last && (
                <fieldset>
                  <legend className="font-display text-4xl leading-tight font-bold text-balance">Where shall we start?</legend>
                  <div className="mt-5 flex flex-col gap-2">
                    {STARTS.map(({ next: to, icon: Icon, title, body }) => (
                      <label key={to} className={cn("flex cursor-pointer items-center gap-4 rounded-xl px-4 py-3 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-accent", start === to ? "bg-accent text-on-accent" : "bg-paper hover:bg-accent-soft")}>
                        <input type="radio" name="startChoice" checked={start === to} onChange={() => setStart(to)} className="sr-only" />
                        <Icon className="size-6 shrink-0" />
                        <span>
                          <span className="block text-lg leading-tight font-semibold">{title}</span>
                          <span className={cn("text-[15px]", start !== to && "text-muted")}>{body}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {state.error && <Alert className="mb-3">{state.error}</Alert>}
        <div className="flex items-center justify-between gap-3">
          <button type="button" onClick={() => go(step - 1)} className={cn(button({ variant: "ghost", size: "lg", className: "rounded-xl px-4" }), step === 0 && "invisible")}>
            Back
          </button>
          <button type="submit" disabled={pending} className={button({ size: "lg", className: "rounded-xl px-8 text-lg" })}>
            {step < last ? "Next" : pending ? "Opening…" : "Open my shop"}
          </button>
        </div>
      </form>

      <Khata shopName={shopName} ownerName={ownerName} open={step > 0} reply={spoken.reply} />
    </div>
  );
}

/** The khata on the counter: its cover takes the shop's name, then opens to Munshi's first line. */
function Khata({ shopName, ownerName, open, reply }: { shopName: string; ownerName: string; open: boolean; reply: string }) {
  const reduce = useReducedMotion();
  return (
    <aside aria-hidden className="relative hidden place-items-center overflow-hidden bg-marigold p-8 [perspective:1600px] lg:grid">
      <div className="relative aspect-[4/5] h-[min(440px,78dvh)]">
        {/* the first page, under the cover */}
        <div className="absolute inset-0 overflow-hidden rounded-r-xl rounded-l-md bg-white shadow-[0_30px_60px_-24px_rgb(80_30_0/0.6)]">
          <div className="ledger-margin h-full bg-surface p-5 pl-16 [--margin-at:3rem]">
            <p className="text-muted">First page</p>
            <AnimatePresence mode="wait" initial={false}>
              <motion.p
                key={reply}
                initial={{ clipPath: "inset(0 100% 0 0)" }}
                animate={{ clipPath: "inset(0 0% 0 0)" }}
                exit={{ opacity: 0, transition: { duration: 0.1 } }}
                transition={{ duration: 0.8, delay: reduce ? 0 : 0.35, ease: [0.4, 0, 0.3, 1] }}
                className="mt-3 text-2xl leading-snug font-medium text-accent"
              >
                {reply}
              </motion.p>
            </AnimatePresence>
          </div>
        </div>
        <motion.div
          className="absolute inset-0 origin-left [backface-visibility:hidden]"
          initial={false}
          animate={{ rotateY: open ? -122 : 0, opacity: open ? 0 : 1 }}
          transition={{ rotateY: { type: "spring", stiffness: 60, damping: 16 }, opacity: { duration: 0.25, delay: open ? 0.35 : 0 } }}
        >
          <div className="bahi-cloth-flat relative flex h-full items-center justify-center rounded-r-xl rounded-l-md p-8 text-center">
            <span className="absolute inset-y-3 left-5 w-0.5 bg-[repeating-linear-gradient(180deg,rgb(255_233_200/0.9)_0_10px,transparent_10px_18px)]" />
            <span className="absolute inset-3 left-9 rounded-lg border border-white/25" />
            <div className="w-full rounded-lg bg-[#fff3d6] px-4 py-6 text-bahi-deep">
              <p className="font-display text-[clamp(1.25rem,2.4vw,1.9rem)] leading-tight font-bold break-words">{shopName.trim() || "Your shop"}</p>
              <p className="mt-2 min-h-6">{ownerName.trim()}</p>
            </div>
          </div>
        </motion.div>
      </div>
    </aside>
  );
}
