"use client";

// How Munshi is put together, as threads running through one pair of hands. Pick a job and its
// route lights up. Every box and route here is a real part of the system.

import { motion, useReducedMotion } from "motion/react";
import { useState } from "react";
import { cn } from "@/lib/utils";

type Side = "in" | "out";
type Box = { id: string; label: string; note: string; side: Side; row: number };

const BOXES: Box[] = [
  { id: "telegram", label: "Telegram", note: "voice notes and text", side: "in", row: 0 },
  { id: "web", label: "The web app", note: "chat, counter, dashboard", side: "in", row: 1 },
  { id: "store", label: "Online store", note: "customers’ orders", side: "in", row: 2 },
  { id: "clock", label: "7 pm clock", note: "the daily check", side: "in", row: 3 },
  { id: "books", label: "The books", note: "Postgres, one shop per owner", side: "out", row: 0 },
  { id: "upi", label: "Cashfree", note: "UPI in, supplier payments out", side: "out", row: 1 },
  { id: "wholesaler", label: "Wholesaler’s agent", note: "another AI, over A2A", side: "out", row: 2 },
  { id: "gst", label: "GST portal", note: "a browser in a sandbox", side: "out", row: 3 },
];

const JOBS: { label: string; route: string[]; story: string }[] = [
  { label: "Write down udhaar", route: ["telegram", "books"], story: "Sarvam hears the voice note, a router picks the right desk, and the desk writes the entry with a tool. The model never touches the books directly." },
  { label: "Collect over UPI", route: ["web", "upi", "books"], story: "The owner approves a signed request, Cashfree makes the link, and its webhook marks the khata when the money arrives." },
  { label: "Restock", route: ["store", "wholesaler", "upi", "books"], story: "An order takes stock low. Munshi’s agent gets a signed quote from the wholesaler’s agent, and one haan orders and pays." },
  { label: "Remind people", route: ["clock", "books", "telegram"], story: "A workflow works out who is due, asks the owner, and sleeps for up to 12 hours until they answer." },
  { label: "Check a GST code", route: ["telegram", "gst"], story: "Sarvam drives a real browser on the official portal, inside a sandbox that can reach nothing else." },
];

const H = 340;
const y = (row: number) => 42 + row * 85;

export function UnderTheCounter() {
  const [job, setJob] = useState(0);
  const reduce = useReducedMotion();
  const { route, story } = JOBS[job]!;

  return (
    <div>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Pick a job">
        {JOBS.map((j, i) => (
          <button
            key={j.label}
            type="button"
            role="radio"
            aria-checked={i === job}
            onClick={() => setJob(i)}
            className={cn("h-10 rounded-lg px-4 text-lg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-white", i === job ? "bg-marigold font-semibold text-bahi-deep" : "bg-white/12 hover:bg-white/20")}
          >
            {j.label}
          </button>
        ))}
      </div>
      <p className="mt-4 min-h-[5.25rem] max-w-[70ch] text-lg leading-snug text-white/90 sm:min-h-14" aria-live="polite">
        {story}
      </p>

      <div className="relative mt-4 hidden md:block" style={{ height: H }}>
        <svg aria-hidden viewBox={`0 0 1000 ${H}`} preserveAspectRatio="none" className="absolute inset-0 size-full">
          {BOXES.map((b) => {
            const on = route.includes(b.id);
            const d = b.side === "in" ? `M 250 ${y(b.row)} C 350 ${y(b.row)}, 350 ${H / 2}, 430 ${H / 2}` : `M 570 ${H / 2} C 650 ${H / 2}, 650 ${y(b.row)}, 750 ${y(b.row)}`;
            return (
              <g key={b.id} fill="none" strokeLinecap="round">
                <path d={d} stroke="rgb(255 255 255 / 0.22)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
                <motion.path
                  key={`${job}-${b.id}`}
                  d={d}
                  stroke="var(--marigold)"
                  strokeWidth={4}
                  strokeDasharray="10 9"
                  vectorEffect="non-scaling-stroke"
                  initial={{ opacity: 0, strokeDashoffset: 0 }}
                  animate={{ opacity: on ? 1 : 0, strokeDashoffset: reduce ? 0 : -190 }}
                  transition={{ opacity: { duration: 0.2 }, strokeDashoffset: { duration: 5, ease: "linear", repeat: Infinity } }}
                />
              </g>
            );
          })}
        </svg>
        {BOXES.map((b) => (
          <Node key={b.id} box={b} on={route.includes(b.id)} className={cn("absolute w-1/4 -translate-y-1/2", b.side === "in" ? "left-0" : "right-0")} style={{ top: y(b.row) }} />
        ))}
        <div className="absolute top-1/2 left-1/2 grid w-[15%] min-w-32 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-2xl bg-marigold py-5 text-bahi-deep">
          <span className="text-5xl leading-none font-bold">म</span>
          <span className="mt-2 text-xl leading-none font-bold">Munshi</span>
          <span className="mt-1.5 text-center text-[15px] leading-tight">four desks, 33 tools</span>
        </div>
      </div>

      <ul className="mt-2 grid grid-cols-2 gap-2 md:hidden">
        {BOXES.map((b) => (
          <li key={b.id}>
            <Node box={b} on={route.includes(b.id)} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Node({ box, on, className, style }: { box: Box; on: boolean; className?: string; style?: React.CSSProperties }) {
  return (
    <div style={style} className={cn("rounded-xl px-4 py-2.5 transition-colors duration-300", on ? "bg-white text-ink" : "bg-bahi-deep/60 text-white/75", className)}>
      <span className="block text-lg leading-tight font-semibold">{box.label}</span>
      <span className={cn("block text-[15px] leading-tight", on ? "text-muted" : "text-white/60")}>{box.note}</span>
    </div>
  );
}
