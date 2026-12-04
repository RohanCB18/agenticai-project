import { connection } from "next/server";
import { Suspense } from "react";
import { getCurrentMerchant } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadWebChat } from "@/lib/web-chat";
import { Chat } from "./chat";

export default function ChatPage() {
  return (
    <main className="mx-auto flex h-[calc(100dvh-3.5rem)] w-full max-w-3xl flex-col px-4 sm:px-6 md:h-dvh">
      <header className="flex items-center gap-3 border-b border-line py-4">
        <span className="relative grid size-10 shrink-0 place-items-center rounded-2xl text-white shadow-glow [background-image:linear-gradient(135deg,var(--accent),var(--accent-2))]">
          <span className="font-display text-lg font-semibold">म</span>
          <span className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-paper bg-success" />
        </span>
        <div>
          <p className="font-display text-lg leading-tight font-semibold">Munshi</p>
          <p className="text-sm text-muted">Say it the way you&apos;d tell your helper.</p>
        </div>
      </header>
      <Suspense fallback={<p className="flex-1 py-6 text-muted">Opening your chat…</p>}>
        <SavedChat />
      </Suspense>
    </main>
  );
}

/** The conversation as it was left, so a refresh or another device carries on from there. */
async function SavedChat() {
  await connection();
  const merchant = await getCurrentMerchant();
  const messages = await loadWebChat(await createClient(), merchant.id);
  return <Chat initialMessages={messages} />;
}
