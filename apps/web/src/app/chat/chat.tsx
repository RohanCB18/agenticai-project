"use client";

import { useChat } from "@ai-sdk/react";
import type { KhataUIMessage } from "@munshi/agents";
import { lastAssistantMessageIsCompleteWithApprovalResponses } from "ai";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Mic,
  RotateCcw,
  Sparkles,
  Square,
  Volume2,
} from "lucide-react";
import { Alert } from "@/components/ui/kit";
import { Stagger, StaggerItem, Waveform } from "@/components/ui/motion";
import { ASK_KEY } from "@/components/command-menu";
import { cn } from "@/lib/utils";
import { startNewChat } from "./actions";
import { footerFor, ReplyFooterView } from "./reply-footer";
import { ToolPart } from "./tool-part";
import { useVoice } from "./use-voice";

const DESK_LABELS = {
  khata: "Khata desk",
  collections: "Collections desk",
  stock: "Stock desk",
  general: "Munshi",
} as const;

const SUGGESTIONS = [
  { text: "Ramesh ne 450 ka saaman liya", hint: "Record udhaar" },
  { text: "ಫಾತಿಮಾ ಎಷ್ಟು ಬಾಕಿ ಇದೆ?", hint: "Ask a balance, in Kannada" },
  { text: "Who owes me money?", hint: "See the khata" },
  { text: "Ramesh ko payment link bhejo", hint: "Collect over UPI" },
];

export function Chat({
  initialMessages = [],
}: {
  initialMessages?: KhataUIMessage[];
}) {
  const [input, setInput] = useState("");
  // A question from the Ctrl+K menu or the dashboard waits here for the owner to press send.
  useEffect(() => {
    const asked = window.sessionStorage?.getItem(ASK_KEY);
    if (!asked) return;
    window.sessionStorage.removeItem(ASK_KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sessionStorage is only there in the browser
    setInput(asked);
  }, []);
  const bottomRef = useRef<HTMLDivElement>(null);
  // Set while the owner is talking rather than typing: replies are spoken back in this language.
  const voiceLanguage = useRef<string | null | undefined>(undefined);
  // How much of each assistant message has already been spoken, so approval continuations speak only the new part.
  const spoken = useRef<{ id: string; length: number } | null>(null);

  const {
    messages,
    setMessages,
    sendMessage,
    addToolApprovalResponse,
    status,
    error,
  } = useChat<KhataUIMessage>({
    // The saved conversation (web_chat_threads); the server saves it again after every reply.
    messages: initialMessages,
    // After the owner approves or denies, continue the agent automatically.
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
  });
  const busy = status === "submitted" || status === "streaming";

  const voice = useVoice((transcript, languageCode) => {
    voiceLanguage.current = languageCode;
    // The server reads this to tag ledger entries as spoken (approval continuations keep it too).
    sendMessage({ text: transcript, metadata: { source: "voice" } });
  });

  // A saved chat opens at its newest message at once: a smooth scroll over 40 messages stopped
  // short of the end in testing. New messages after that scroll smoothly.
  const opened = useRef(false);
  useEffect(() => {
    bottomRef.current?.scrollIntoView({
      behavior: opened.current ? "smooth" : "auto",
      block: "end",
    });
    opened.current = true;
  }, [messages]);

  // When a voice turn finishes, speak the reply text that hasn't been spoken yet.
  const { speak } = voice;
  useEffect(() => {
    if (status !== "ready" || voiceLanguage.current === undefined) return;
    const last = messages.at(-1);
    if (last?.role !== "assistant") return;
    const text = last.parts
      .map((p) => (p.type === "text" ? p.text : ""))
      .join(" ")
      .trim();
    const from = spoken.current?.id === last.id ? spoken.current.length : 0;
    spoken.current = { id: last.id, length: text.length };
    const fresh = text.slice(from).trim();
    if (fresh) speak(fresh, voiceLanguage.current);
  }, [status, messages, speak]);

  function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    voiceLanguage.current = undefined; // typing switches spoken replies off
    voice.stopSpeaking();
    sendMessage({ text: trimmed });
    setInput("");
  }

  const recording = voice.state === "recording";
  const micLabel = recording
    ? "Stop and send"
    : voice.state === "transcribing"
      ? "Listening…"
      : "Talk to Munshi";

  return (
    <>
      <div
        className="no-scrollbar flex flex-1 flex-col gap-5 overflow-y-auto py-6"
        aria-live="polite"
      >
        {messages.length > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              voice.stopSpeaking();
              await startNewChat();
              setMessages([]);
            }}
            className="inline-flex items-center gap-1.5 self-end rounded-full border border-line bg-surface px-3 py-1 text-xs font-medium text-muted shadow-card transition-colors hover:text-ink disabled:opacity-50"
          >
            <RotateCcw className="size-3.5" /> New chat
          </button>
        )}
        {messages.length === 0 && (
          <div className="flex flex-1 animate-rise flex-col items-center justify-center gap-6 py-8 text-center">
            <span className="grid size-16 animate-float place-items-center rounded-3xl bg-accent-soft text-accent shadow-glow">
              <Sparkles className="size-7" />
            </span>
            <div>
              <h2 className="font-display text-2xl font-semibold tracking-tight">
                What happened at the shop?
              </h2>
              <p className="mt-1 text-muted">
                Tap the mic and speak, or try one of these, in any language.
              </p>
            </div>
            <Stagger className="grid w-full max-w-xl gap-2 sm:grid-cols-2">
              {SUGGESTIONS.map((s) => (
                <StaggerItem key={s.text}>
                  <button
                    onClick={() => send(s.text)}
                    className="spotlight group flex h-full w-full flex-col items-start gap-0.5 rounded-2xl border border-line bg-surface p-3.5 text-left shadow-card transition-[border-color,transform,box-shadow] hover:-translate-y-0.5 hover:border-accent/50 hover:shadow-lift"
                  >
                    <span className="text-xs font-medium text-accent">
                      {s.hint}
                    </span>
                    <span className="text-sm">{s.text}</span>
                  </button>
                </StaggerItem>
              ))}
            </Stagger>
          </div>
        )}

        {messages.map((message, index) => (
          <motion.div
            key={message.id}
            layout="position"
            initial={
              message.role === "user"
                ? { opacity: 0, x: 24, scale: 0.92 }
                : { opacity: 0, y: 14 }
            }
            animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            style={{
              transformOrigin:
                message.role === "user" ? "bottom right" : "bottom left",
            }}
            className={
              message.role === "user" ? "flex justify-end" : "flex gap-3"
            }
          >
            {message.role === "assistant" && (
              <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-marigold text-base font-bold text-bahi-deep">
                म
              </span>
            )}
            <div
              className={
                message.role === "user"
                  ? "contents"
                  : "flex min-w-0 flex-1 flex-col gap-2"
              }
            >
              {message.parts.map((part, i) => {
                if (part.type === "text") {
                  return message.role === "user" ? (
                    <p
                      key={i}
                      className="max-w-[85%] rounded-3xl rounded-br-lg bg-accent px-4 py-2.5 text-on-accent shadow-glow"
                    >
                      {part.text}
                    </p>
                  ) : (
                    <p
                      key={i}
                      className="max-w-[90%] leading-relaxed whitespace-pre-wrap"
                    >
                      {part.text}
                    </p>
                  );
                }
                if (part.type.startsWith("tool-")) {
                  return (
                    <ToolPart
                      key={i}
                      part={part as never}
                      onDecision={addToolApprovalResponse}
                    />
                  );
                }
                return null;
              })}
              {message.role === "assistant" && (
                <ReplyFooterView
                  footer={footerFor(
                    messages,
                    index,
                    !(busy && index === messages.length - 1),
                  )}
                />
              )}
              {message.role === "assistant" &&
                message.metadata?.desk &&
                message.metadata.desk !== "general" && (
                  <p className="text-sm font-semibold text-muted">
                    {DESK_LABELS[message.metadata.desk]}
                  </p>
                )}
            </div>
          </motion.div>
        ))}

        <AnimatePresence>
          {status === "submitted" && (
            <motion.div
              key="writing"
              className="flex items-center gap-3 text-sm text-muted"
              role="status"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, transition: { duration: 0.12 } }}
            >
              <span className="flex gap-1 rounded-2xl border border-line bg-surface px-3.5 py-3 shadow-card">
                {[0, 150, 300].map((d) => (
                  <span
                    key={d}
                    className="size-1.5 animate-bounce rounded-full bg-accent"
                    style={{ animationDelay: `${d}ms` }}
                  />
                ))}
              </span>
              Munshi is writing…
            </motion.div>
          )}
        </AnimatePresence>
        {voice.state === "speaking" && (
          <button
            onClick={voice.stopSpeaking}
            className="inline-flex items-center gap-2 self-start rounded-full bg-accent-soft px-3 py-1.5 text-sm text-accent"
          >
            <Volume2 className="size-4" /> Munshi is speaking · Stop
          </button>
        )}
        {(error || voice.error) && (
          <Alert>{voice.error ?? readableError(error!)}</Alert>
        )}
        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className="pb-4"
      >
        <div className="flex items-center gap-2 rounded-3xl border border-line bg-surface p-2 shadow-lift transition-[border-color,box-shadow] focus-within:border-accent/60 focus-within:ring-4 focus-within:ring-accent/10">
          <motion.button
            whileTap={{ scale: 0.88 }}
            animate={recording ? { scale: [1, 1.06, 1] } : { scale: 1 }}
            transition={
              recording
                ? { duration: 1.2, repeat: Infinity, ease: "easeInOut" }
                : { type: "spring", stiffness: 500, damping: 26 }
            }
            type="button"
            onClick={recording ? voice.stop : voice.start}
            disabled={busy || voice.state === "transcribing"}
            aria-label={micLabel}
            aria-pressed={recording}
            title={micLabel}
            className={cn(
              "relative grid size-11 shrink-0 place-items-center rounded-2xl transition-colors disabled:opacity-50",
              recording
                ? "bg-danger text-white"
                : "bg-accent-soft text-accent hover:bg-accent hover:text-on-accent",
            )}
          >
            {recording && (
              <span className="absolute inset-0 animate-ping rounded-2xl bg-danger/40" />
            )}
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={recording ? "stop" : "mic"}
                className="relative grid place-items-center"
                initial={{ opacity: 0, rotate: -90, scale: 0.5 }}
                animate={{ opacity: 1, rotate: 0, scale: 1 }}
                exit={{ opacity: 0, rotate: 90, scale: 0.5 }}
                transition={{ duration: 0.18 }}
              >
                {recording ? (
                  <Square className="size-4 fill-current" />
                ) : (
                  <Mic className="size-5" />
                )}
              </motion.span>
            </AnimatePresence>
          </motion.button>
          <label htmlFor="message" className="sr-only">
            Message
          </label>
          <AnimatePresence>
            {recording && (
              <motion.span
                key="wave"
                initial={{ opacity: 0, width: 0 }}
                animate={{ opacity: 1, width: "auto" }}
                exit={{ opacity: 0, width: 0 }}
                className="ml-1 overflow-hidden"
              >
                <Waveform className="h-5 text-danger" />
              </motion.span>
            )}
          </AnimatePresence>
          <input
            id="message"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              recording
                ? "Listening… tap ■ when done"
                : "Ramesh took ₹450 on credit…"
            }
            className="min-w-0 flex-1 bg-transparent px-2 py-2.5 outline-none placeholder:text-muted/60"
            autoComplete="off"
          />
          <motion.button
            whileTap={{ scale: 0.88, rotate: -12 }}
            animate={{ scale: input.trim() ? 1 : 0.9 }}
            transition={{ type: "spring", stiffness: 500, damping: 24 }}
            type="submit"
            disabled={busy || !input.trim()}
            aria-label="Send"
            className="grid size-11 shrink-0 place-items-center rounded-2xl bg-accent text-on-accent shadow-glow transition-[filter,opacity] hover:brightness-110 disabled:opacity-40 disabled:shadow-none"
          >
            <ArrowUp className="size-5" />
          </motion.button>
        </div>
        <p className="mt-2 text-center text-xs text-muted">
          Munshi asks before it moves money or sends anything.
        </p>
      </form>
    </>
  );
}

function readableError(error: Error) {
  try {
    const parsed = JSON.parse(error.message) as { error?: string };
    if (parsed.error) return parsed.error;
  } catch {
    // not JSON
  }
  return error.message || "Something went wrong. Try again.";
}
