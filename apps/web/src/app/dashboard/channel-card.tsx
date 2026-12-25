"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckCircle2, ExternalLink, Send } from "lucide-react";
import { Card, button } from "@/components/ui/kit";
import { Waveform } from "@/components/ui/motion";
import type { MessagingChannel } from "@/lib/channels/types";

type Props = {
  channel: MessagingChannel;
  /** Who is linked: the Telegram profile name, or a masked WhatsApp number. */
  linkedAs: string | null;
  configured: boolean;
};

const COPY: Record<MessagingChannel, { name: string; setup: string }> = {
  telegram: { name: "Telegram", setup: "Create a bot with @BotFather and add TELEGRAM_BOT_TOKEN to apps/web/.env.local." },
  whatsapp: { name: "WhatsApp", setup: "Add the WhatsApp Cloud API keys to apps/web/.env.local." },
};

export function ChannelCard({ channel, linkedAs, configured }: Props) {
  const router = useRouter();
  const [link, setLink] = useState<{ code: string; url: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const { name, setup } = COPY[channel];

  async function call(method: "POST" | "DELETE") {
    setPending(true);
    setError(null);
    try {
      const res = await fetch(`/api/channels/link?channel=${channel}`, { method });
      const body = res.status === 204 ? null : ((await res.json()) as { code?: string; url?: string | null; error?: string });
      if (!res.ok) throw new Error(body?.error ?? "Something went wrong.");
      if (method === "POST" && body?.code) setLink({ code: body.code, url: body.url ?? null });
      else router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setPending(false);
    }
  }

  const icon = (
    <span className={`grid size-10 shrink-0 place-items-center rounded-xl text-white ${channel === "telegram" ? "bg-[#229ED9]" : "bg-[#25D366]"}`}>
      <Send className="size-[18px]" />
    </span>
  );

  if (linkedAs) {
    return (
      <Card className="flex flex-wrap items-center gap-3 px-4 py-3.5">
        <span className={`grid size-11 shrink-0 place-items-center rounded-full text-white ${channel === "telegram" ? "bg-[#1b86b8]" : "bg-[#128c4b]"}`}>
          <Waveform className="h-[18px]" />
        </span>
        <p className="min-w-0 flex-1 leading-tight">
          <span className="block font-medium">Listening on {name}</span>
          <span className="block text-sm text-muted">Voice notes and texts from {linkedAs}</span>
        </p>
        <button onClick={() => call("DELETE")} disabled={pending} className={button({ variant: "ghost", size: "sm" })}>
          Disconnect
        </button>
        {error && <p className="w-full text-sm text-danger">{error}</p>}
      </Card>
    );
  }

  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex items-start gap-3">
        {icon}
        <div>
          <p className="font-medium">Connect {name}</p>
          <p className="text-sm text-muted">Send Munshi voice notes from your phone, in any language.</p>
        </div>
      </div>

      {!configured ? (
        <p className="rounded-xl bg-paper px-3 py-2 text-sm text-muted">{setup}</p>
      ) : link ? (
        <div className="flex flex-col gap-2.5 text-sm">
          {channel === "telegram" && link.url ? (
            <>
              <a href={link.url} target="_blank" rel="noreferrer" className={button({ className: "self-start" })}>
                Open Munshi in Telegram <ExternalLink className="size-4" />
              </a>
              <p className="text-muted">Tap Start in Telegram. The link works once, for 15 minutes.</p>
            </>
          ) : (
            <>
              <p>From your phone, send this on WhatsApp within 15 minutes:</p>
              <p className="self-start rounded-xl border border-accent/40 bg-accent-soft px-3.5 py-2 font-mono text-lg tracking-wider text-accent">MUNSHI {link.code}</p>
              {link.url && (
                <a href={link.url} target="_blank" rel="noreferrer" className="self-start text-accent underline-offset-4 hover:underline">
                  Open in WhatsApp
                </a>
              )}
            </>
          )}
          <button onClick={() => router.refresh()} className={button({ variant: "ghost", size: "sm", className: "self-start" })}>
            <CheckCircle2 className="size-4" /> Done, refresh
          </button>
        </div>
      ) : (
        <button onClick={() => call("POST")} disabled={pending} className={button({ variant: "secondary", className: "self-start" })}>
          {pending ? "Creating link…" : `Connect ${name}`}
        </button>
      )}
      {error && <p className="text-sm text-danger">{error}</p>}
    </Card>
  );
}
