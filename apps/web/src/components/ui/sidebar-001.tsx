"use client";

// "Animated Sidebar" by unlumen, from 21st.dev (https://21st.dev/r/unlumen/sidebar-001).
// Adapted for Munshi: its colour tokens, Next.js links, and an icon on each item.

import * as React from "react";
import { createContext, memo, useCallback, useContext, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "motion/react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

const MotionChevron = motion.create(ChevronRight);

// ─── Hover context ─────────────────────────────────────────────────────────────

interface HoverRect {
  top: number;
  height: number;
  left: number;
}

const HoverContext = createContext<{
  hovered: string | null;
  hoverRect: HoverRect | null;
  containerRef: React.RefObject<HTMLDivElement | null>;
  /** A callback ref for the box the hover highlight measures items against. */
  attachContainer: (el: HTMLDivElement | null) => void;
  setHovered: (id: string | null, rect?: HoverRect | null) => void;
}>({
  hovered: null,
  hoverRect: null,
  containerRef: { current: null },
  attachContainer: () => {},
  setHovered: () => {},
});

function HoverProvider({ children }: { children: React.ReactNode }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hovered, setHoveredId] = useState<string | null>(null);
  const [hoverRect, setHoverRect] = useState<HoverRect | null>(null);

  const setHovered = useCallback((id: string | null, rect?: HoverRect | null) => {
    setHoveredId(id);
    setHoverRect(rect ?? null);
  }, []);
  const attachContainer = useCallback((el: HTMLDivElement | null) => {
    containerRef.current = el;
  }, []);

  const value = useMemo(() => ({ hovered, hoverRect, containerRef, attachContainer, setHovered }), [hovered, hoverRect, attachContainer, setHovered]);

  return <HoverContext.Provider value={value}>{children}</HoverContext.Provider>;
}

// ─── HoverHighlight ────────────────────────────────────────────────────────────

function HoverHighlight() {
  const { hoverRect, hovered } = useContext(HoverContext);

  return (
    <AnimatePresence>
      {hovered && hoverRect && (
        <motion.div
          key="sb001-hover-bg"
          className="pointer-events-none absolute z-0 rounded-lg bg-accent-soft"
          style={{ right: 0 }}
          initial={false}
          animate={{ top: hoverRect.top + 2, height: hoverRect.height - 4, left: hoverRect.left, opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ type: "spring", stiffness: 300, damping: 30 }}
        />
      )}
    </AnimatePresence>
  );
}

// ─── Sidebar001Item ────────────────────────────────────────────────────────────

export interface Sidebar001ItemProps {
  href: string;
  label: React.ReactNode;
  icon?: React.ReactNode;
  isActive: boolean;
  isNew?: boolean;
  className?: string;
  onClick?: React.MouseEventHandler<HTMLAnchorElement>;
}

export const Sidebar001Item = memo(function Sidebar001Item({ href, label, icon, isActive, isNew, className, onClick }: Sidebar001ItemProps) {
  const { hovered, setHovered, containerRef } = useContext(HoverContext);
  const isHovered = hovered === href;
  const itemRef = useRef<HTMLDivElement>(null);

  const opacity = isActive ? 1 : hovered !== null ? (isHovered ? 1 : 0.45) : 0.7;
  const x = isActive ? 8 : isHovered ? 6 : 0;

  return (
    <div className="relative">
      {isActive && (
        <motion.span
          layoutId="sb001-active-bar"
          className="pointer-events-none absolute top-1/2 left-[4px] z-10 h-[2px] -translate-y-1/2 rounded-full bg-accent"
          animate={{ width: 23 }}
          transition={{ type: "spring", stiffness: 800, damping: 40 }}
        />
      )}

      <motion.span
        className="pointer-events-none absolute top-1/2 left-0 h-px -translate-y-1/2 bg-ink/50"
        animate={{ width: isActive ? 0 : isHovered ? 26 : 18 }}
        transition={{ type: "spring", stiffness: 600, damping: 30 }}
      />
      <motion.span className="pointer-events-none absolute top-1/4 left-0 h-px w-[13px] bg-ink/25" />
      <motion.span className="pointer-events-none absolute top-0 left-0 h-px w-[16px] bg-ink/25" />
      <motion.span className="pointer-events-none absolute top-3/4 left-0 h-px w-[13px] bg-ink/25" />

      <motion.div
        ref={itemRef}
        animate={{ opacity, x }}
        transition={{ type: "spring", stiffness: 700, damping: 30 }}
        style={{ transformOrigin: "left center" }}
      >
        <Link
          href={href}
          onClick={onClick}
          aria-current={isActive ? "page" : undefined}
          onMouseEnter={() => {
            const el = itemRef.current;
            const container = containerRef.current;
            if (el && container) {
              const elRect = el.getBoundingClientRect();
              const containerRect = container.getBoundingClientRect();
              setHovered(href, { top: elRect.top - containerRect.top, height: elRect.height, left: 25 });
            } else {
              setHovered(href);
            }
          }}
          onMouseLeave={() => setHovered(null)}
          className={cn("relative ml-2 flex items-center gap-2.5 py-2 pl-5 text-sm select-none", isActive && "font-semibold text-accent", className)}
        >
          {icon && <span className="relative z-1 shrink-0 [&_svg]:size-4">{icon}</span>}
          <span className="relative z-1 truncate">{label}</span>
          {isNew && <span className="size-1.5 shrink-0 rounded-full bg-accent" />}
        </Link>
      </motion.div>
    </div>
  );
});

// ─── Sidebar001Separator ───────────────────────────────────────────────────────

export function Sidebar001Separator({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <div className={cn("mt-2 py-3 pl-3 text-xs font-semibold tracking-[0.12em] text-ink/40 uppercase", className)}>{children}</div>;
}

// ─── Sidebar001Group ───────────────────────────────────────────────────────────

export interface Sidebar001GroupProps {
  label: React.ReactNode;
  children: React.ReactNode;
  defaultOpen?: boolean;
  icon?: React.ReactNode;
  className?: string;
}

export function Sidebar001Group({ label, children, defaultOpen = false, icon, className }: Sidebar001GroupProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const id = useId();
  const { setHovered, containerRef } = useContext(HoverContext);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const handleMouseEnter = useCallback(() => {
    const el = buttonRef.current;
    const container = containerRef.current;
    if (el && container) {
      const elRect = el.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      setHovered(id, { top: elRect.top - containerRect.top, height: elRect.height, left: 0 });
    } else {
      setHovered(id);
    }
  }, [id, setHovered, containerRef]);

  return (
    <div className={cn("flex flex-col", className)}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={() => setHovered(null)}
        className="group relative z-1 flex w-full items-center gap-1.5 py-1.5 pr-2 text-left select-none"
      >
        {icon && <span className="shrink-0 text-ink/35 [&_svg]:size-3.5">{icon}</span>}
        <span className="flex-1 text-sm text-ink/45 transition-colors duration-150 group-hover:text-ink/70">{label}</span>
        <MotionChevron size={14} strokeWidth={2.5} className="mr-1 shrink-0 text-ink/25" animate={{ rotate: isOpen ? 90 : 0 }} transition={{ type: "spring", stiffness: 500, damping: 30 }} />
      </button>

      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ type: "spring", stiffness: 420, damping: 34 }}
            style={{ overflow: "hidden" }}
          >
            <div className="flex flex-col pl-3">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ─── Sidebar001Section ─────────────────────────────────────────────────────────

export function Sidebar001Section({ label, children, className }: { label?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col", className)}>
      {label && <Sidebar001Separator>{label}</Sidebar001Separator>}
      {children}
    </div>
  );
}

// ─── Sidebar001Content ─────────────────────────────────────────────────────────

export function Sidebar001Content({ children, className }: { children: React.ReactNode; className?: string }) {
  const { attachContainer } = useContext(HoverContext);

  return (
    <div className={cn("no-scrollbar flex-1 overflow-y-auto py-2", className)} data-scroll-viewport>
      <div ref={attachContainer} className="relative px-1">
        <HoverHighlight />
        {children}
      </div>
    </div>
  );
}

// ─── Sidebar001 (with resize) ──────────────────────────────────────────────────

export interface Sidebar001Props {
  children: React.ReactNode;
  className?: string;
  /** Initial width in px. Default: 240 */
  defaultWidth?: number;
  /** Min resize width in px. Default: 160 */
  minWidth?: number;
  /** Max resize width in px. Default: 400 */
  maxWidth?: number;
}

export function Sidebar001({ children, className, defaultWidth = 240, minWidth = 160, maxWidth = 400 }: Sidebar001Props) {
  const [width, setWidth] = useState(defaultWidth);
  const dragging = useRef(false);
  const startX = useRef(0);
  const startW = useRef(0);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      dragging.current = true;
      startX.current = e.clientX;
      startW.current = width;
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    },
    [width],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!dragging.current) return;
      setWidth(Math.min(maxWidth, Math.max(minWidth, startW.current + e.clientX - startX.current)));
    },
    [minWidth, maxWidth],
  );

  const onPointerUp = useCallback(() => {
    dragging.current = false;
  }, []);

  return (
    <HoverProvider>
      <aside className={cn("relative flex h-full shrink-0 flex-col bg-surface/70 backdrop-blur-xl", className)} style={{ width }}>
        {children}

        {/* Resize handle */}
        <div className="group/handle absolute top-0 right-0 z-20 h-full w-1 cursor-col-resize" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}>
          <div className="absolute top-0 right-0 h-full w-px bg-line transition-colors duration-150 group-hover/handle:bg-accent/60" />
        </div>
      </aside>
    </HoverProvider>
  );
}

// ─── Sidebar001Header / Footer ─────────────────────────────────────────────────

export function Sidebar001Header({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <div className={cn("shrink-0 px-4 pt-5 pb-3", className)}>{children}</div>;
}

export function Sidebar001Footer({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <div className={cn("shrink-0 border-t border-line px-4 pt-3 pb-4", className)}>{children}</div>;
}

export default Sidebar001;
