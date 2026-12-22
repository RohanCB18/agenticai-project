"use client";

// Ctrl+K anywhere: go to a page, or hand what was typed to Munshi. Built on cmdk (MIT).

import { Command } from "cmdk";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { BookOpen, IndianRupee, LogOut, MessageCircle, Package, ScanBarcode, Search, Settings, Store, Truck, Undo2 } from "lucide-react";
import { signOut } from "@/app/login/actions";

const OPEN = "munshi:command";
/** What the chat page puts in its box when it opens, then clears. Not in the URL: it can name a customer. */
export const ASK_KEY = "munshi:ask";

export const openCommandMenu = () => window.dispatchEvent(new Event(OPEN));

const PAGES: { href: string; label: string; words: string; icon: ReactNode }[] = [
  { href: "/dashboard", label: "Khata", words: "dashboard home udhaar balances books", icon: <BookOpen /> },
  { href: "/dashboard/counter", label: "Counter", words: "bill billing sell scan till", icon: <ScanBarcode /> },
  { href: "/chat", label: "Talk to Munshi", words: "chat ask voice", icon: <MessageCircle /> },
  { href: "/dashboard/shop", label: "Online store", words: "orders website", icon: <Store /> },
  { href: "/dashboard/products", label: "Products and GST", words: "stock hsn tax", icon: <Package /> },
  { href: "/dashboard/suppliers", label: "Suppliers", words: "wholesaler pay", icon: <Truck /> },
  { href: "/dashboard/settings", label: "Settings", words: "api tokens sign in", icon: <Settings /> },
];

const ASKS: { text: string; icon: ReactNode }[] = [
  { text: "Who owes me the most?", icon: <IndianRupee /> },
  { text: "Weekend aa raha hai, stock tayyar karo", icon: <Truck /> },
  { text: "Undo the last entry", icon: <Undo2 /> },
];

const row =
  "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-[15px] text-ink outline-none data-[selected=true]:bg-accent data-[selected=true]:text-on-accent [&_svg]:size-[18px] [&_svg]:shrink-0";
const group = "[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-muted";

export function CommandMenu() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const show = () => setOpen(true);
    window.addEventListener("keydown", key);
    window.addEventListener(OPEN, show);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener(OPEN, show);
    };
  }, []);

  const close = () => {
    setOpen(false);
    setText("");
  };
  const go = (href: string) => {
    close();
    router.push(href);
  };
  const ask = (question: string) => {
    askMunshi(question);
    go("/chat");
  };

  return (
    <Command.Dialog
      open={open}
      onOpenChange={(next) => (next ? setOpen(true) : close())}
      label="Search or ask Munshi"
      overlayClassName="fixed inset-0 z-[60] bg-ink/40 data-[state=open]:animate-[fade-in_0.15s_ease-out]"
      contentClassName="fixed top-[12vh] left-1/2 z-[61] w-[min(560px,calc(100vw-2rem))] -translate-x-1/2 overflow-hidden rounded-2xl bg-surface shadow-lift data-[state=open]:animate-[drop-in_0.18s_cubic-bezier(0.2,0.9,0.3,1.2)]"
    >
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Search className="size-[18px] text-muted" />
        <Command.Input value={text} onValueChange={setText} placeholder="Go to a page, or ask Munshi anything" className="h-13 w-full bg-transparent text-base outline-none placeholder:text-muted" />
      </div>
      <Command.List className="max-h-[min(340px,56vh)] overflow-y-auto p-1.5">
        {text.trim() && (
          <Command.Group forceMount className={group}>
            <Command.Item forceMount value={`ask ${text}`} onSelect={() => ask(text.trim())} className={row}>
              <MessageCircle /> <span className="truncate">Ask Munshi: {text.trim()}</span>
            </Command.Item>
          </Command.Group>
        )}
        <Command.Group heading="Go to" className={group}>
          {PAGES.map((p) => (
            <Command.Item key={p.href} value={`${p.label} ${p.words}`} onSelect={() => go(p.href)} className={row}>
              {p.icon} {p.label}
            </Command.Item>
          ))}
        </Command.Group>
        <Command.Group heading="Ask Munshi" className={group}>
          {ASKS.map((a) => (
            <Command.Item key={a.text} value={a.text} onSelect={() => ask(a.text)} className={row}>
              {a.icon} {a.text}
            </Command.Item>
          ))}
        </Command.Group>
        <Command.Group heading="Account" className={group}>
          <Command.Item value="Sign out log out" onSelect={() => void signOut()} className={row}>
            <LogOut /> Sign out
          </Command.Item>
        </Command.Group>
      </Command.List>
    </Command.Dialog>
  );
}

/** Leaves a question for the chat page to put in its box. The owner still presses send. */
export function askMunshi(question: string) {
  try {
    sessionStorage.setItem(ASK_KEY, question);
  } catch {
    // Storage is blocked: the chat opens with an empty box.
  }
}
