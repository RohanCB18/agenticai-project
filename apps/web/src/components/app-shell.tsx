"use client";

// The signed-in owner's frame. A shop's khata is a red cloth ledger with a stitched spine, so the
// menu is that spine: narrow, always whole on a small laptop screen, with the open page's tab
// sticking out of it like a ledger's index tab. On phones it becomes a bar along the bottom.

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { motion } from "motion/react";
import { BookOpen, LogOut, MessageCircle, Package, ScanBarcode, Search, Settings, Store, Truck } from "lucide-react";
import { signOut } from "@/app/login/actions";
import { CommandMenu, openCommandMenu } from "@/components/command-menu";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/dashboard", label: "Khata", icon: BookOpen, phone: true },
  { href: "/dashboard/counter", label: "Counter", icon: ScanBarcode, phone: true },
  { href: "/chat", label: "Munshi", icon: MessageCircle, phone: true },
  { href: "/dashboard/shop", label: "Store", icon: Store, phone: true },
  { href: "/dashboard/products", label: "Products", icon: Package, phone: false },
  { href: "/dashboard/suppliers", label: "Suppliers", icon: Truck, phone: true },
  { href: "/dashboard/settings", label: "Settings", icon: Settings, phone: false },
];

const spring = { type: "spring", stiffness: 480, damping: 38 } as const;

const Mark = ({ className }: { className?: string }) => (
  <span className={cn("grid place-items-center rounded-lg bg-marigold leading-none font-bold text-bahi-deep", className)} aria-hidden>
    म
  </span>
);

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  // The longest matching link is the active one, so /dashboard/shop doesn't also light up Khata.
  const active = NAV.map((i) => i.href)
    .filter((href) => pathname === href || pathname.startsWith(href + "/"))
    .sort((a, b) => b.length - a.length)[0];

  return (
    <div className="flex min-h-dvh w-full">
      <aside className="bahi-cloth sticky top-0 z-40 hidden h-dvh w-[88px] shrink-0 flex-col text-white md:flex">
        <Link href="/dashboard" aria-label="Munshi, your khata" className="grid shrink-0 place-items-center pt-3 pr-1.5 pb-1.5 outline-none focus-visible:ring-2 focus-visible:ring-marigold">
          <Mark className="size-9 text-xl" />
        </Link>
        <button
          type="button"
          onClick={openCommandMenu}
          title="Search or ask Munshi (Ctrl K)"
          className="mr-auto mb-1 ml-3 flex h-7 items-center gap-1 rounded-md px-1.5 text-xs text-white/80 outline-none transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-marigold"
        >
          <Search className="size-3.5" /> Ctrl K
        </button>
        <nav className="flex min-h-0 flex-1 flex-col" aria-label="Pages">
          {NAV.map(({ href, label, icon: Icon }) => {
            const on = active === href;
            return (
              <Link
                key={href}
                href={href}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "group relative flex max-h-[62px] min-h-0 flex-1 flex-col items-center justify-center gap-0.5 pr-1.5 text-[13px] leading-none outline-none transition-colors focus-visible:ring-2 focus-visible:ring-marigold focus-visible:ring-inset",
                  on ? "font-semibold text-bahi" : "text-white/85 hover:text-white",
                )}
              >
                {on && <motion.span layoutId="ledger-tab" className="absolute inset-y-0.5 right-0 left-2 rounded-l-xl bg-paper" transition={spring} />}
                <Icon className="relative size-5 transition-transform duration-200 group-hover:-translate-y-0.5" strokeWidth={on ? 2.25 : 1.9} />
                <span className="relative">{label}</span>
              </Link>
            );
          })}
        </nav>
        <form action={signOut} className="grid shrink-0 place-items-center py-1.5 pr-1.5">
          <button aria-label="Sign out" title="Sign out" className="grid size-8 place-items-center rounded-lg text-white/70 outline-none transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-marigold">
            <LogOut className="size-4" />
          </button>
        </form>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col pb-16 md:pb-0">
        <div className="bahi-cloth-flat sticky top-0 z-30 flex h-14 shrink-0 items-center gap-1 px-4 text-white md:hidden">
          <Link href="/dashboard" className="mr-auto flex items-center gap-2.5 text-lg font-semibold">
            <Mark className="size-8 text-lg" /> Munshi
          </Link>
          <button type="button" onClick={openCommandMenu} aria-label="Search or ask Munshi" className="grid size-10 place-items-center rounded-lg hover:bg-white/10">
            <Search className="size-5" />
          </button>
          {NAV.filter((i) => !i.phone).map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} aria-label={label} aria-current={active === href ? "page" : undefined} className={cn("grid size-10 place-items-center rounded-lg", active === href ? "bg-white text-bahi" : "hover:bg-white/10")}>
              <Icon className="size-5" />
            </Link>
          ))}
        </div>
        {children}
      </div>

      <nav className="bahi-cloth-flat fixed inset-x-0 bottom-0 z-50 flex h-16 text-white md:hidden" aria-label="Pages">
        {NAV.filter((i) => i.phone).map(({ href, label, icon: Icon }) => {
          const on = active === href;
          return (
            <Link key={href} href={href} aria-current={on ? "page" : undefined} className={cn("relative flex flex-1 flex-col items-center justify-center gap-1 text-xs leading-none", on ? "font-semibold text-bahi" : "text-white/90")}>
              {on && <motion.span layoutId="phone-tab" className="absolute inset-x-1 top-0 bottom-1.5 rounded-b-xl bg-paper" transition={spring} />}
              <Icon className="relative size-5" />
              <span className="relative">{label}</span>
            </Link>
          );
        })}
      </nav>
      <CommandMenu />
    </div>
  );
}
