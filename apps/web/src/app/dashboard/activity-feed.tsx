"use client";

import { BadgeIndianRupee, Box, Landmark, Link2, Pencil, ReceiptText, ScanBarcode, Search, ShoppingBag, Sparkles, Truck, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { Timeline } from "@/components/ui/timeline";
import type { Activity, ActivityIcon } from "@/lib/activity";

const ICONS: Record<ActivityIcon, ReactNode> = {
  bill: <ScanBarcode />,
  cart: <ShoppingBag />,
  money: <BadgeIndianRupee />,
  link: <Link2 />,
  truck: <Truck />,
  box: <Box />,
  person: <UserRound />,
  receipt: <ReceiptText />,
  search: <Search />,
  bank: <Landmark />,
  edit: <Pencil />,
  spark: <Sparkles />,
};

/** The audit log as a day-by-day feed. `now` comes from the server so both renders agree. */
export function ActivityFeed({ items, now }: { items: Activity[]; now: number }) {
  return (
    <Timeline
      label="What Munshi did"
      now={now}
      maxHeight={440}
      events={items.map((a) => ({ id: a.id, at: a.at, actor: a.actor, title: a.title, meta: a.meta, detail: a.detail, tone: a.tone, icon: ICONS[a.icon] }))}
    />
  );
}
