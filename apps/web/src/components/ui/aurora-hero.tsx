"use client";

// "Aurora Hero" by sarmaasis (Caliper UI), from 21st.dev (https://21st.dev/r/sarmaasis/aurora-hero).
// Adapted for Munshi: indigo / violet / sky light, its colour tokens, real links and a slot under the buttons.

import Link from "next/link";
import { type ReactNode, useEffect, useRef } from "react";
import { motion } from "motion/react";
import {
  Magnetic,
  TextReveal,
  useScrollAway,
} from "@/components/ui/motion-plus";
import { cn } from "@/lib/utils";

export function AuroraHero({
  badge,
  title,
  highlight,
  description,
  primary,
  primaryHref,
  secondary,
  secondaryHref,
  children,
  className,
}: {
  badge: string;
  title: string;
  highlight: string;
  description: string;
  primary: string;
  primaryHref: string;
  secondary: string;
  secondaryHref: string;
  children?: ReactNode;
  className?: string;
}) {
  const root = useRef<HTMLElement>(null);
  // Scrolling down, the hero's words drift up and fade (Framer Motion's useScroll + useTransform).
  const away = useScrollAway(root);

  // Pointer position eases into two CSS variables, so React never re-renders on move.
  useEffect(() => {
    const el = root.current;
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    let tx = 0.5,
      ty = 0.5,
      x = 0.5,
      y = 0.5;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      tx = (e.clientX - r.left) / r.width;
      ty = (e.clientY - r.top) / r.height;
    };
    const loop = () => {
      x += (tx - x) * 0.06;
      y += (ty - y) * 0.06;
      el.style.setProperty("--px", x.toFixed(3));
      el.style.setProperty("--py", y.toFixed(3));
      raf = requestAnimationFrame(loop);
    };
    el.addEventListener("pointermove", move);
    raf = requestAnimationFrame(loop);
    return () => {
      el.removeEventListener("pointermove", move);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <section
      ref={root}
      className={cn(
        "relative isolate flex min-h-[640px] w-full items-center justify-center overflow-hidden px-6 pt-28 pb-24 text-ink [--px:0.5] [--py:0.5]",
        className,
      )}
    >
      <div aria-hidden="true" className="absolute inset-0 -z-10">
        <div
          className="absolute top-1/2 left-1/2 size-[44rem] rounded-full bg-indigo-400/30 blur-[110px] [animation:aur-a_18s_ease-in-out_infinite] motion-reduce:animate-none dark:bg-indigo-500/25"
          style={{
            translate:
              "calc(-80% + var(--px) * 90px) calc(-70% + var(--py) * 60px)",
          }}
        />
        <div
          className="absolute top-1/2 left-1/2 size-[38rem] rounded-full bg-sky-300/35 blur-[110px] [animation:aur-b_22s_ease-in-out_infinite] motion-reduce:animate-none dark:bg-sky-500/15"
          style={{
            translate:
              "calc(-10% - var(--px) * 70px) calc(-60% + var(--py) * 80px)",
          }}
        />
        <div
          className="absolute top-1/2 left-1/2 size-[34rem] rounded-full bg-fuchsia-400/25 blur-[110px] [animation:aur-c_26s_ease-in-out_infinite] motion-reduce:animate-none dark:bg-fuchsia-500/15"
          style={{
            translate:
              "calc(-50% + var(--px) * 50px) calc(-10% - var(--py) * 50px)",
          }}
        />
        <div className="absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)] [background-image:linear-gradient(to_right,color-mix(in_oklab,currentColor_7%,transparent)_1px,transparent_1px),linear-gradient(to_bottom,color-mix(in_oklab,currentColor_7%,transparent)_1px,transparent_1px)] [background-size:56px_56px]" />
        <div className="absolute inset-0 [background-image:url(&quot;data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E&quot;)] opacity-[0.18] mix-blend-overlay" />
      </div>

      <motion.div
        className="mx-auto flex max-w-3xl flex-col items-center text-center"
        style={away}
      >
        <span className="relative inline-flex animate-rise items-center gap-2 overflow-hidden rounded-full border border-line bg-surface/60 px-3.5 py-1.5 text-xs font-medium backdrop-blur">
          <span className="size-1.5 rounded-full bg-accent" />
          {badge}
          <span
            aria-hidden="true"
            className="absolute inset-y-0 -left-full w-1/2 -skew-x-12 bg-gradient-to-r from-transparent via-ink/10 to-transparent [animation:aur-shine_4.5s_ease-in-out_infinite] motion-reduce:hidden"
          />
        </span>
        <h1 className="mt-7 font-display text-5xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-7xl">
          <TextReveal text={title} delay={0.1} />{" "}
          <TextReveal
            text={highlight}
            delay={0.1 + title.split(" ").length * 0.08}
            wordClassName="text-gradient pb-1"
          />
        </h1>
        <p className="mt-6 max-w-xl animate-rise text-base leading-7 text-pretty text-muted [animation-delay:160ms] sm:text-lg">
          {description}
        </p>
        <div className="mt-9 flex animate-rise flex-wrap items-center justify-center gap-3 [animation-delay:240ms]">
          <Magnetic>
            <Link
              href={primaryHref}
              className="shine group inline-flex h-12 items-center gap-2 rounded-full bg-ink px-6 text-sm font-medium text-paper transition-[transform,opacity] outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-paper active:scale-[0.97]"
            >
              {primary}
              <svg
                viewBox="0 0 24 24"
                className="size-4 transition-transform group-hover:translate-x-0.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </Link>
          </Magnetic>
          <Magnetic>
            <Link
              href={secondaryHref}
              className="inline-flex h-12 items-center rounded-full border border-line bg-surface/60 px-6 text-sm font-medium backdrop-blur transition-colors outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-accent active:scale-[0.97]"
            >
              {secondary}
            </Link>
          </Magnetic>
        </div>
        {children}
      </motion.div>
      <style>{`@keyframes aur-a{0%,100%{transform:translate(0,0) scale(1)}50%{transform:translate(8%,10%) scale(1.15)}}@keyframes aur-b{0%,100%{transform:translate(0,0) scale(1.1)}50%{transform:translate(-10%,6%) scale(.9)}}@keyframes aur-c{0%,100%{transform:translate(0,0)}50%{transform:translate(6%,-10%) scale(1.2)}}@keyframes aur-shine{0%,60%{transform:translateX(0)}100%{transform:translateX(420%)}}`}</style>
    </section>
  );
}
