"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { BookOpen, LogOut, MessageCircle, Package, ScanBarcode, Settings, Store, Truck } from "lucide-react";
import { signOut } from "@/app/login/actions";
import { Logo, button } from "@/components/ui/kit";
import { Sidebar001, Sidebar001Content, Sidebar001Footer, Sidebar001Header, Sidebar001Item, Sidebar001Section } from "@/components/ui/sidebar-001";
import { cn } from "@/lib/utils";

const NAV = [
  {
    label: "Books",
    items: [
      { href: "/dashboard", label: "Khata", icon: <BookOpen /> },
      { href: "/chat", label: "Talk to Munshi", icon: <MessageCircle /> },
    ],
  },
  {
    label: "Shop",
    items: [
      { href: "/dashboard/counter", label: "Counter", icon: <ScanBarcode /> },
      { href: "/dashboard/shop", label: "Online store", icon: <Store /> },
      { href: "/dashboard/products", label: "Products & GST", icon: <Package /> },
    ],
  },
  {
    label: "Money out",
    items: [{ href: "/dashboard/suppliers", label: "Suppliers", icon: <Truck /> }],
  },
  {
    label: "Account",
    items: [{ href: "/dashboard/settings", label: "Settings", icon: <Settings /> }],
  },
];

const ALL = NAV.flatMap((s) => s.items);

/** The signed-in owner's frame: the 21st.dev animated sidebar on wide screens, a top bar with tabs on phones. */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  // The longest matching link is the active one, so /dashboard/shop doesn't also light up Khata.
  const active = ALL.map((i) => i.href)
    .filter((href) => pathname === href || pathname.startsWith(href + "/"))
    .sort((a, b) => b.length - a.length)[0];

  return (
    <div className="flex min-h-dvh w-full">
      <div className="sticky top-0 hidden h-dvh md:block">
        <Sidebar001 defaultWidth={248} minWidth={208} maxWidth={320}>
          <Sidebar001Header>
            <Link href="/dashboard" className="flex items-center gap-2.5">
              <Logo />
              <span className="flex flex-col leading-tight">
                <span className="font-display text-lg font-semibold">Munshi</span>
                <span className="text-xs text-muted">ಮುನ್ಷಿ · मुंशी</span>
              </span>
            </Link>
          </Sidebar001Header>
          <Sidebar001Content>
            {NAV.map((section) => (
              <Sidebar001Section key={section.label} label={section.label}>
                {section.items.map((item) => (
                  <Sidebar001Item key={item.href} href={item.href} label={item.label} icon={item.icon} isActive={active === item.href} />
                ))}
              </Sidebar001Section>
            ))}
          </Sidebar001Content>
          <Sidebar001Footer className="flex flex-col gap-3">
            <div className="relative overflow-hidden rounded-2xl border border-line bg-accent-soft/60 p-3.5">
              <p className="text-sm font-semibold">Say it, Munshi writes it</p>
              <p className="mt-0.5 text-xs text-muted">&ldquo;Ramesh ne 450 ka saaman liya&rdquo;</p>
              <Link href="/chat" className={button({ size: "sm", className: "mt-3 w-full" })}>
                <MessageCircle className="size-4" /> Talk to Munshi
              </Link>
            </div>
            <form action={signOut}>
              <button className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-muted transition-colors hover:bg-accent-soft/60 hover:text-ink">
                <LogOut className="size-4" /> Sign out
              </button>
            </form>
          </Sidebar001Footer>
        </Sidebar001>
      </div>

      <div className="flex min-w-0 flex-1 flex-col bg-ledger">
        <div className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-surface/80 px-4 backdrop-blur-xl md:hidden">
          <Link href="/dashboard" className="flex shrink-0 items-center gap-2">
            <Logo className="size-7" />
            <span className="hidden font-display font-semibold min-[420px]:inline">Munshi</span>
          </Link>
          <nav className="no-scrollbar -mr-4 ml-auto flex min-w-0 gap-1 overflow-x-auto pr-4">
            {ALL.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-label={item.label}
                title={item.label}
                className={cn(
                  "grid size-9 shrink-0 place-items-center rounded-xl text-muted transition-colors [&_svg]:size-[18px]",
                  active === item.href ? "bg-accent-soft text-accent" : "hover:bg-accent-soft/60",
                )}
              >
                {item.icon}
              </Link>
            ))}
            <form action={signOut}>
              <button aria-label="Sign out" title="Sign out" className="grid size-9 shrink-0 place-items-center rounded-xl text-muted hover:bg-accent-soft/60 [&_svg]:size-[18px]">
                <LogOut />
              </button>
            </form>
          </nav>
        </div>
        {children}
      </div>
    </div>
  );
}
