"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { askMunshi, openCommandMenu } from "@/components/command-menu";

/** Opens the chat with this written in its box. Nothing is sent until the owner presses send. */
export function AskButton({ ask, className, children, label }: { ask: string; className?: string; children: ReactNode; label?: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      aria-label={label}
      title={ask}
      className={className}
      onClick={() => {
        askMunshi(ask);
        router.push("/chat");
      }}
    >
      {children}
    </button>
  );
}

/** The search box that opens the Ctrl+K menu. */
export function SearchButton({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <button type="button" onClick={openCommandMenu} className={className}>
      {children}
    </button>
  );
}
