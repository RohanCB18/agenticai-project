import "server-only";
import {
  approvalResponse,
  askedAboutRepeat,
  claimsUnbackedAction,
  EMPTY_REPLY_NOTE,
  endsWithQuestion,
  NOT_RECORDED,
  plainYesNo,
  closePendingApprovals,
  completedActions,
  detectLanguage,
  NOTHING_SAVED,
  replyFooter,
  UNBACKED_CLAIM_NOTE,
  type PendingApproval,
  pendingApprovals,
  latestQuoteId,
  quoteLines,
  readQuote,
  SARVAM_LANGUAGE,
  synthesize,
  toolOutputs,
  transcribe,
  trimThread,
} from "@munshi/agents";
import { formatINR, type Language, rupeesToPaise } from "@munshi/db";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ModelMessage } from "ai";
import { buildKhataAgent } from "@/lib/agent";
import { BILL_APPROVAL_PREFIX, decideBill, handleBillPhoto } from "@/lib/bills";
import { answerReminders, startReminders } from "@/lib/reminder-runs";
import { paymentNote, whatsappButton } from "@/lib/reminders";
import { alertLowStock, decideRestock, pendingRestockAsk, RESTOCK_APPROVAL_PREFIX } from "@/lib/restock";
import { createAdminClient } from "@/lib/supabase/admin";
import { payoutsConfigured } from "@/lib/cashfree-payouts";
import { reconcilePayouts, watchPayouts } from "@/lib/supplier-payouts";
import { traced } from "@/lib/telemetry";
import { ON_DEMAND_KEY, REMINDER_APPROVAL_PREFIX } from "@/workflows/reminder-hook";
import { learnFromTurn } from "@/lib/memory";
import { rememberInThread } from "./history";
import type { ChannelSender, Inbound, LinkButton, MessagingChannel } from "./types";

const APP_NAME: Record<MessagingChannel, string> = { telegram: "Telegram", whatsapp: "WhatsApp" };

const notLinked = (channel: MessagingChannel) =>
  `Namaste! This chat isn't linked to a Munshi shop yet. Open Munshi → Dashboard → Connect ${APP_NAME[channel]}.`;

const HELP =
  'Send me a voice note or a text in any language, like "Ramesh ne 450 ka saaman liya", "Fatima ne 200 diye" or "Kaun kaun udhaar pe hai?" You can also send a photo of a supplier bill to update your stock, or /reminders to see who should pay you and send them payment links.';

/** Time for thinking in one turn: the webhook function is stopped at 60 s (maxDuration). */
const TURN_BUDGET_MS = 45_000;
const FAILED_TURN = "⚠️ Sorry, I couldn't finish that just now. Please send it again in a minute.";
// Asking again is safe: a new payment link cancels the customer's open one, and the same
// wholesaler quote always gives the same order.
const FAILED_AFTER_APPROVAL =
  "⚠️ Sorry, I couldn't finish after your OK, so I couldn't show you the result. It may have gone through: ask again and I'll redo it safely (a new payment link replaces the old one, and the same wholesaler quote never orders twice).";

/**
 * Handles one incoming chat message on any messaging channel. Runs after the webhook has
 * answered the platform, using the admin client: there is no browser session, so the
 * linked chat account is the identity. Every khata query is still scoped to its merchant.
 */
export async function handleInbound(inbound: Inbound, sender: ChannelSender) {
  const startedAt = Date.now();
  const admin = createAdminClient();
  const { channel, chatId } = inbound;

  // Platforms retry webhooks: process each update once.
  const { error: duplicate } = await admin.from("inbound_updates").insert({ channel, external_id: inbound.updateId });
  if (duplicate) {
    if (duplicate.code === "23505") return;
    throw new Error(`Dedupe failed: ${duplicate.message}`);
  }

  if (inbound.kind === "link") return linkAccount(admin, inbound, sender);

  const { data: link } = await admin.from("channel_links").select("merchant_id").eq("channel", channel).eq("external_user_id", chatId).maybeSingle();
  if (!link) {
    if (inbound.kind === "decision") await inbound.acknowledge?.("stale");
    return sender.sendText(chatId, notLinked(channel));
  }

  const { data: merchant, error } = await admin.from("merchants").select("id, shop_name, preferred_language").eq("id", link.merchant_id).single();
  if (error || !merchant) throw new Error(`Linked merchant missing: ${error?.message}`);
  const language = merchant.preferred_language as Language;

  // Bills skip the agent entirely: their text is untrusted, so it must not reach the prompt.
  if (inbound.kind === "image") {
    return handleBillPhoto(admin, sender, { chatId, channel, merchantId: merchant.id, image: await inbound.download(), filename: inbound.filename });
  }
  if (inbound.kind === "decision" && inbound.approvalId.startsWith(BILL_APPROVAL_PREFIX)) {
    const billId = inbound.approvalId.slice(BILL_APPROVAL_PREFIX.length);
    await inbound.acknowledge?.(inbound.approved ? "approved" : "denied");
    return sender.sendText(chatId, await decideBill(admin, merchant.id, billId, inbound.approved));
  }
  // Reminder lists belong to a workflow run that is waiting for this tap.
  if (inbound.kind === "decision" && inbound.approvalId.startsWith(REMINDER_APPROVAL_PREFIX)) {
    const answered = await answerReminders(merchant.id, inbound.approvalId.slice(REMINDER_APPROVAL_PREFIX.length), inbound.approved);
    await inbound.acknowledge?.(answered ? (inbound.approved ? "approved" : "denied") : "stale");
    if (!answered) return sender.sendText(chatId, "That reminder list was already answered or has expired. Send /reminders for a fresh one.");
    if (inbound.approved) await sender.showWorking?.(chatId, "typing");
    return;
  }
  // A restock ask Munshi sent when stock ran low: "haan" orders that exact quote and pays the
  // supplier, in code, with no model in between. A tap, or (below) a typed or spoken "haan".
  const answerRestockAsk = async (approvalId: string, approved: boolean, ownerSaid?: string) => {
    if (approved) await sender.showWorking?.(chatId, "typing");
    const answer = await decideRestock(admin, merchant.id, approvalId, approved);
    await sender.sendText(chatId, answer.text, answer.buttons);
    // So "pay kar diya?" next is answered knowing the order and the payment.
    await rememberInThread(admin, merchant.id, channel, { munshi: answer.text, owner: ownerSaid });
    if (answer.askAgain) await alertLowStock(admin, merchant.id);
    if (answer.paying) await watchPayouts(admin, merchant.id, { forMs: watchTime(startedAt) }).catch(logWatchError);
  };
  if (inbound.kind === "decision" && inbound.approvalId.startsWith(RESTOCK_APPROVAL_PREFIX)) {
    await inbound.acknowledge?.(inbound.approved ? "approved" : "denied");
    return answerRestockAsk(inbound.approvalId, inbound.approved);
  }

  // Supplier payment pages still waiting: ask Cashfree, in case its webhook never came. The owner
  // hears how one ended before the answer to whatever they asked.
  await reconcilePayouts(admin, merchant.id).catch((error: unknown) => console.error("[munshi] payout check failed:", error instanceof Error ? error.message : error));

  const { data: thread } = await admin.from("agent_threads").select("messages, updated_at").eq("merchant_id", merchant.id).eq("channel", channel).maybeSingle();
  let messages = (thread?.messages ?? []) as ModelMessage[];
  let ownerText = ""; // what the owner said this turn, if they said anything
  let replyLanguage: string | null = null; // set for voice notes: Munshi answers by voice too

  if (inbound.kind === "decision") {
    const pending = pendingApprovals(messages).find((p) => p.approvalId === inbound.approvalId);
    if (!pending) {
      await inbound.acknowledge?.("stale");
      return sender.sendText(chatId, "That request was already handled.");
    }
    await inbound.acknowledge?.(inbound.approved ? "approved" : "denied");
    messages = [...messages, approvalResponse(pending.approvalId, inbound.approved)];
  } else {
    let text = "";
    if (inbound.kind === "text") {
      text = inbound.text.trim();
      if (/^\/(start|help)\b/i.test(text)) return sender.sendText(chatId, `Munshi is ready for ${merchant.shop_name}. ${HELP}`);
      if (/^\/reminders?\b/i.test(text)) return remindNow(sender, channel, chatId, merchant.id);
    } else if (inbound.kind === "voice") {
      const apiKey = process.env.SARVAM_API_KEY;
      if (!apiKey) throw new Error("SARVAM_API_KEY is missing");
      await sender.showWorking?.(chatId, "typing");
      const heard = await transcribe({ apiKey, audio: await inbound.download(), filename: inbound.filename, keyterms: await shopKeyterms(admin, merchant.id) });
      text = heard.transcript;
      replyLanguage = heard.languageCode ?? SARVAM_LANGUAGE[language];
      if (!text) return sender.sendText(chatId, "Couldn't hear that clearly. Please send the voice note again.");
      await sender.sendText(chatId, `🎤 ${text}`); // show what Munshi heard, so a mishearing is easy to spot
    } else {
      return sender.sendText(chatId, `I understand texts, voice notes and photos of bills. ${HELP}`);
    }
    if (!text) return;
    // A plain "haan" or "nahi", typed or said, right after a restock ask answers that ask, like its
    // buttons. Only when the ask came after Munshi's last reply and that reply asked nothing:
    // otherwise the owner may be answering the reply (the ask's buttons still work).
    const said = plainYesNo(text);
    if (said !== null && !endsWithQuestion(lastReplyText(messages))) {
      const ask = await pendingRestockAsk(admin, merchant.id, thread?.updated_at ? new Date(thread.updated_at as string) : null).catch((error: unknown) => {
        console.error("[munshi] restock ask lookup failed:", error instanceof Error ? error.message : error);
        return null;
      });
      if (ask) {
        console.info(`[munshi] "${text}" answers restock ask ${ask}`);
        return answerRestockAsk(ask, said, text);
      }
    }
    ownerText = text;
    messages = [...closePendingApprovals(messages), { role: "user", content: text }];
  }

  await sender.showWorking?.(chatId, "typing");
  const agentFor = (extraNote?: string, everyTool = false) =>
    buildKhataAgent({ db: admin, merchant: { id: merchant.id, shopName: merchant.shop_name, language }, source: channel, channel, extraNote, everyTool });
  // Each run is one Langfuse trace, under this shop and chat. Retries are tagged with why.
  const trace = { merchantId: merchant.id, channel, source: replyLanguage ? "voice" : undefined };
  // The run and its retries share what is left of the turn's time, so it ends while there is still
  // time to tell the owner. Past the platform's limit the function is stopped with nothing said.
  const abortSignal = AbortSignal.timeout(Math.max(5_000, TURN_BUDGET_MS - (Date.now() - startedAt)));
  const afterApproval = inbound.kind === "decision" && inbound.approved;
  let responseMessages: ModelMessage[];
  let text: string;
  try {
    const result = await traced(trace, () => agentFor().generate({ messages, abortSignal }));
    console.info(`[munshi] ${channel} run: ${runSummary(result)}`);
    responseMessages = result.responseMessages;
    text = result.text.trim();

    // A reply that says "likh diya" with no tool behind it: try once more from the owner's
    // message, told what went wrong. If it still claims without acting, say so plainly.
    if (claimsUnbackedAction(text, completedActions(responseMessages), askedAboutRepeat(responseMessages))) {
      console.warn("[munshi] reply claimed an action no tool took; retrying:", text);
      const retry = await traced({ ...trace, reason: "retry:unbacked-claim" }, () => agentFor(UNBACKED_CLAIM_NOTE).generate({ messages, abortSignal }));
      console.info(`[munshi] ${channel} retry run: ${runSummary(retry)}`);
      responseMessages = retry.responseMessages;
      text = retry.text.trim();
      if (claimsUnbackedAction(text, completedActions(responseMessages), askedAboutRepeat(responseMessages))) text = `${text}\n\n${NOTHING_SAVED}`;
    }
    // The model sometimes ends with no words at all. Give it one more turn with any tool results in
    // hand, told its answer was empty: asked again with nothing new, it came back empty again. The
    // retry has every tool: live, a desk without the one it needed came back empty twice in a row.
    if (!text && pendingApprovals([...messages, ...responseMessages]).length === 0) {
      const retry = await traced({ ...trace, reason: "retry:empty-reply" }, () =>
        agentFor(EMPTY_REPLY_NOTE, true).generate({ messages: [...messages, ...responseMessages], abortSignal }),
      );
      console.warn(`[munshi] ${channel} empty reply; asked again: ${runSummary(retry)}`);
      responseMessages = [...responseMessages, ...retry.responseMessages];
      text = retry.text.trim() || "Sorry, I couldn't put that into words. Please ask again.";
    }
  } catch (error) {
    console.error(`[munshi] ${channel} run failed${abortSignal.aborted ? " (out of time)" : ""}:`, error instanceof Error ? error.message : error);
    // The thread isn't saved, so an approval stays unanswered and the next message closes it. What
    // a tool already did (a link created) stays done: after an OK, the owner must check first.
    return sender.sendText(chatId, afterApproval ? FAILED_AFTER_APPROVAL : FAILED_TURN);
  }
  messages = trimThread([...messages, ...responseMessages]);
  await admin.from("agent_threads").upsert({ merchant_id: merchant.id, channel, messages, updated_at: new Date().toISOString() });
  // What this exchange taught Munshi, learned while the owner reads the reply (it never delays it).
  const learning = ownerText && text ? learnFromTurn(admin, merchant.id, { owner: ownerText, reply: text, source: channel }) : null;

  // New payment links: make sure the owner gets the link, with a button to pass it on.
  // Receipts come from the tools' own output, so the owner can tell what was really saved. The web
  // chat shows the same footer (replyFooter), built from the same tool results.
  const footer = replyFooter({
    ownerText,
    reply: text,
    actions: completedActions(responseMessages),
    repeatAsked: askedAboutRepeat(responseMessages),
    awaitingApproval: pendingApprovals(messages).length > 0,
  });
  let reply = footer.receipts.length && text ? `${text}\n\n${footer.receipts.join("\n")}` : text;
  if (footer.notice) {
    if (footer.notice === NOT_RECORDED) console.warn("[munshi] owner reported an entry but nothing was recorded:", ownerText);
    reply = `${reply}\n\n${footer.notice}`;
  }
  const buttons: LinkButton[] = [];
  for (const output of toolOutputs(responseMessages, "sendPaymentLink")) {
    const out = output as { status?: string; url?: string; customer?: string; amount?: string };
    if (out.status !== "sent" || !out.url) continue;
    if (!reply.includes(out.url)) reply += `\n\nUPI link: ${out.url}`;
    const phone = await customerPhone(admin, merchant.id, out.customer);
    buttons.push(whatsappButton(out.customer ?? "customer", phone, paymentNote(out.customer ?? "", merchant.shop_name, out.amount ?? "", out.url)));
  }
  // A supplier payment page (Easy Split): the owner pays it themselves, so it opens straight away.
  for (const output of toolOutputs(responseMessages, "paySupplier")) {
    const out = output as { status?: string; url?: string; supplier?: string; amount?: string };
    if (out.status !== "pay_link" || !out.url) continue;
    if (!reply.includes(out.url)) reply += `\n\nPay here: ${out.url}`;
    buttons.push({ text: `Pay ${out.amount ?? ""} to ${out.supplier ?? "the supplier"}`.replace(/\s+/g, " "), url: out.url });
  }

  // In-shop QRs go out as an image, before the reply, so the customer can scan straight away.
  for (const output of toolOutputs(responseMessages, "showPaymentQr")) {
    const out = output as { status?: string; qrId?: string; customer?: string; amount?: string };
    if (out.status !== "qr_ready" || !out.qrId) continue;
    const { data: qr } = await admin.from("payment_qrs").select("qr_png").eq("id", out.qrId).eq("merchant_id", merchant.id).single();
    if (qr) await sender.sendPhoto(chatId, Uint8Array.from(Buffer.from(qr.qr_png, "base64")), `${out.customer ?? "Customer"}: ${out.amount ?? ""}. Scan with any UPI app.`);
  }

  // Charts go out as pictures, before the reply that describes them.
  for (const output of toolOutputs(responseMessages, "makeChart")) {
    const out = output as { status?: string; chartId?: string; title?: string };
    if (out.status !== "chart_ready" || !out.chartId) continue;
    const { data: chart } = await admin.from("charts").select("png_base64").eq("id", out.chartId).eq("merchant_id", merchant.id).single();
    if (chart) await sender.sendPhoto(chatId, Uint8Array.from(Buffer.from(chart.png_base64, "base64")), `📊 ${out.title ?? "Chart"}`);
  }

  if (reply) {
    await sender.sendText(chatId, reply, buttons);
    // Speak the answer only: receipts and links are for reading.
    if (replyLanguage && text) await speakReply(sender, chatId, text, replyLanguage);
  }
  for (const approval of pendingApprovals(messages)) {
    const labels =
      approval.toolName === "placeSupplierOrder"
        ? { yes: "✅ Haan, order karo", no: "❌ Nahi" }
        : approval.toolName === "paySupplier"
          ? { yes: "✅ Haan, pay karo", no: "❌ Nahi" }
          : undefined;
    await sender.sendApproval(chatId, approvalPrompt(approval, messages), approval.approvalId, labels);
  }

  // A sale or stock update may have taken something to its alert level: ask about restocking now,
  // after the reply. Skipped while an approval is waiting, so the owner answers one thing at a time.
  if (pendingApprovals(messages).length === 0) await alertLowStock(admin, merchant.id);

  // A supplier payment from the balance that Cashfree hadn't confirmed yet: keep asking for the rest
  // of this function's time, so "Paid" usually follows within seconds, webhook or not.
  if (toolOutputs(responseMessages, "paySupplier").some((o) => (o as { status?: string }).status === "payout_started")) {
    await watchPayouts(admin, merchant.id, { forMs: watchTime(startedAt) }).catch(logWatchError);
  }
  // Finished before the function ends, or the platform may stop it halfway.
  await learning;
}

/** The words of Munshi's last reply in the thread ("" if there is none). */
function lastReplyText(messages: ModelMessage[]) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!;
    if (message.role === "user") return "";
    if (message.role !== "assistant") continue;
    const words = typeof message.content === "string" ? message.content : message.content.map((part) => (part.type === "text" ? part.text : "")).join(" ");
    if (words.trim()) return words.trim();
  }
  return "";
}

/** What is left of the webhook function's 60 s for watching a payment, with a margin. */
const watchTime = (startedAt: number) => Math.max(0, 55_000 - (Date.now() - startedAt));
const logWatchError = (error: unknown) => console.error("[munshi] payout watch failed:", error instanceof Error ? error.message : error);

async function linkAccount(admin: SupabaseClient, inbound: Inbound & { kind: "link" }, sender: ChannelSender) {
  const { channel, chatId } = inbound;
  const { data: row } = await admin.from("channel_link_codes").select("merchant_id, expires_at").eq("code", inbound.code).eq("channel", channel).maybeSingle();
  if (!row || new Date(row.expires_at) < new Date()) {
    return sender.sendText(chatId, `That link has expired. Open Munshi → Dashboard → Connect ${APP_NAME[channel]} for a fresh one.`);
  }

  // One account per shop and one shop per account: replace any earlier link on either side.
  await admin.from("channel_links").delete().eq("channel", channel).eq("merchant_id", row.merchant_id);
  await admin.from("channel_links").delete().eq("channel", channel).eq("external_user_id", chatId);
  const { error } = await admin
    .from("channel_links")
    .insert({ merchant_id: row.merchant_id, channel, external_user_id: chatId, profile_name: inbound.profileName ?? null });
  if (error) throw new Error(`Link failed: ${error.message}`);
  await admin.from("channel_link_codes").delete().eq("merchant_id", row.merchant_id).eq("channel", channel);
  await admin.from("agent_threads").delete().eq("merchant_id", row.merchant_id).eq("channel", channel);

  const { data: merchant } = await admin.from("merchants").select("shop_name").eq("id", row.merchant_id).single();
  await sender.sendText(chatId, `✅ Linked to ${merchant?.shop_name ?? "your shop"}.\n\n${HELP}`);
}

/** /reminders: the same list as the evening one, right now. The workflow sends it. */
async function remindNow(sender: ChannelSender, channel: MessagingChannel, chatId: string, merchantId: string) {
  if (channel !== "telegram") return sender.sendText(chatId, "Udhaar reminders work on Telegram for now.");
  await sender.showWorking?.(chatId, "typing");
  const run = await startReminders({ merchantId, chatId, key: ON_DEMAND_KEY });
  if (!run.started) await sender.sendText(chatId, "Your last reminder list is still waiting for an answer. Tap Haan or Nahi on it first.");
}

/** One log line per model run: steps, tools in order, how it ended. Enough to debug from Vercel's logs. */
function runSummary(run: { steps: { toolCalls: { toolName: string }[] }[]; finishReason: string; text: string }) {
  const tools = run.steps.flatMap((step) => step.toolCalls.map((call) => call.toolName));
  return `${run.steps.length} steps, tools ${tools.join(" > ") || "none"}, finished ${run.finishReason}, ${run.text.trim().length} chars`;
}

/** Customer and product names bias speech recognition toward this shop's vocabulary. */
async function shopKeyterms(admin: SupabaseClient, merchantId: string) {
  const [customers, products] = await Promise.all([
    admin.from("customers").select("name, aliases").eq("merchant_id", merchantId),
    admin.from("products").select("name, aliases").eq("merchant_id", merchantId),
  ]);
  return [...(customers.data ?? []), ...(products.data ?? [])].flatMap((r) => [r.name as string, ...((r.aliases as string[]) ?? [])]);
}

async function customerPhone(admin: SupabaseClient, merchantId: string, name?: string) {
  if (!name) return null;
  const { data } = await admin.from("customers").select("phone").eq("merchant_id", merchantId).eq("name", name).limit(1).maybeSingle();
  return data?.phone ? data.phone.replace(/\D/g, "") : null;
}

async function speakReply(sender: ChannelSender, chatId: string, text: string, languageCode: string) {
  const apiKey = process.env.SARVAM_API_KEY;
  if (!apiKey) return;
  try {
    await sender.showWorking?.(chatId, "voice");
    // Speak in the reply's own language: with a standing "Kannada only", a Hindi voice note gets a
    // Kannada reply, which the Hindi voice can't read.
    const written = await detectLanguage({ apiKey, text }).catch(() => null);
    const mp3 = await synthesize({
      apiKey,
      text,
      languageCode: written?.languageCode ?? languageCode,
      codec: "mp3",
      model: process.env.SARVAM_TTS_MODEL || undefined,
      speaker: process.env.SARVAM_TTS_SPEAKER || undefined,
    });
    await sender.sendVoice(chatId, mp3);
  } catch (error) {
    // The text reply already went out; a missing voice reply shouldn't fail the turn.
    console.error("[munshi] voice reply failed:", error);
  }
}

function approvalPrompt(approval: PendingApproval, messages: ModelMessage[]) {
  if (approval.toolName === "placeSupplierOrder") {
    // Read from the wholesaler's signed quote, so the owner approves exactly what will be ordered.
    const quoteId = latestQuoteId(messages);
    const quote = quoteId ? readQuote(quoteId) : null;
    const supplier = (toolOutputs(messages, "askSupplierQuote").at(-1) as { supplier?: string } | undefined)?.supplier ?? "the wholesaler";
    if (!quote) return `🔐 Needs your OK\n\nOrder the latest quote from ${supplier}?`;
    return [`🔐 Needs your OK`, "", `Order from ${supplier}:`, ...quoteLines(quote.lines), "", `Total ${quote.total}`, `Delivery ${quote.deliverySlot}, pay on delivery`].join("\n");
  }
  if (approval.toolName === "paySupplier") {
    const { supplierName, amount } = (approval.input ?? {}) as { supplierName?: string; amount?: number };
    // Where the money goes, from the supplierDues lookup (the owner's saved account), never from the model's words.
    const dues = toolOutputs(messages, "supplierDues").at(-1) as { supplier?: string; payTo?: string } | undefined;
    const to = dues?.payTo && dues.supplier?.toLowerCase() === supplierName?.toLowerCase() ? ` to ${dues.payTo}` : "";
    const how = payoutsConfigured()
      ? "Munshi pays it from your Cashfree balance; if the balance can't, you get a Cashfree page to pay instead."
      : "Munshi makes a Cashfree payment page for you to pay, and Cashfree sends the money on.";
    return `🔐 Needs your OK\n\nPay ${supplierName ?? "the supplier"} ${amount ? formatINR(rupeesToPaise(amount)) : ""}${to}? ${how}`;
  }
  if (approval.toolName === "sendPaymentLink") {
    const { customerName, amount } = (approval.input ?? {}) as { customerName?: string; amount?: number };
    // The amount the code worked out (the full balance when none was said), not the model's words.
    const what = approval.reason ?? (amount ? formatINR(rupeesToPaise(amount)) : "their full balance");
    return `🔐 Needs your OK\n\nSend ${customerName ?? "the customer"} a UPI payment link for ${what}?`;
  }
  return `🔐 Needs your OK: ${approval.toolName}`;
}
