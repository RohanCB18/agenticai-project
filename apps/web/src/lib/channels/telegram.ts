import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { type ChannelSender, decisionPayload, type Inbound, parseDecisionPayload } from "./types";

// Telegram Bot API (10.3). Docs: https://core.telegram.org/bots/api

const MAX_DOWNLOAD_BYTES = 20 * 1024 * 1024; // bots can download files up to 20 MB

export class TelegramNotConfiguredError extends Error {
  constructor() {
    super("Telegram is not configured. Create a bot with @BotFather and add TELEGRAM_BOT_TOKEN to apps/web/.env.local.");
    this.name = "TelegramNotConfiguredError";
  }
}

export function telegramToken() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new TelegramNotConfiguredError();
  return token;
}

/**
 * The secret Telegram echoes in X-Telegram-Bot-Api-Secret-Token on every webhook call.
 * Derived from the bot token so there is no extra key to manage (scripts/telegram-dev.mjs
 * derives the same value).
 */
export function telegramWebhookSecret(token: string) {
  return createHmac("sha256", token).update("munshi-telegram-webhook").digest("base64url");
}

export function verifyTelegramSecret(header: string | null, token: string) {
  if (!header) return false;
  const expected = Buffer.from(telegramWebhookSecret(token));
  const actual = Buffer.from(header);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** The waits before a call is made again: three tries in all. */
const TRY_AGAIN_AFTER_MS = [500, 2_000];
/**
 * No new try starts later than this. A connection that can't be made takes about 10 s to give up,
 * so that gets one more try, and a chat turn (60 s in all) isn't spent waiting for Telegram.
 */
const TRY_AGAIN_FOR_MS = 15_000;

/** Errors from before there was a connection: Telegram can't have got the message. */
const NEVER_SENT = ["UND_ERR_CONNECT_TIMEOUT", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"];

/**
 * Whether a call that got no answer is made again.
 * - "always": the default. A dropped connection (ECONNRESET) doesn't say whether Telegram got the
 *   message, and Telegram has no way to send one at most once. Between a rare notice twice and a
 *   lost one, Munshi picks twice: live, on 23 Dec 2026, one dropped connection meant the owner never
 *   heard that a delivery had arrived.
 * - "if-never-sent": only when Telegram can't have got it, for what mustn't be there twice.
 * - "never": for what isn't worth waiting for.
 */
type TryAgain = "always" | "if-never-sent" | "never";

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function call<T>(method: string, body: Record<string, unknown> | FormData, tryAgain: TryAgain = "always"): Promise<T> {
  const isForm = body instanceof FormData;
  const url = `https://api.telegram.org/bot${telegramToken()}/${method}`;
  const started = Date.now();
  for (let tries = 1; ; tries++) {
    const wait = tryAgain === "never" ? undefined : TRY_AGAIN_AFTER_MS[tries - 1];
    const inTime = (ms: number) => Date.now() - started + ms <= TRY_AGAIN_FOR_MS;

    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: isForm ? undefined : { "content-type": "application/json" },
        body: isForm ? body : JSON.stringify(body),
      });
    } catch (error) {
      // fetch throws only when no answer came. The reason is in the cause: the message is always "fetch failed".
      const code = (error as { cause?: { code?: string } }).cause?.code;
      const allowed = tryAgain === "always" || (code !== undefined && NEVER_SENT.includes(code));
      if (wait === undefined || !allowed || !inTime(wait)) throw error;
      console.warn(`[munshi] Telegram ${method}: try ${tries} got no answer (${code ?? "unknown reason"}), trying again`);
      await pause(wait);
      continue;
    }

    // An answer is final, except "too many messages, wait n seconds": that one wasn't sent.
    const data = (await res.json()) as { ok: boolean; result?: T; description?: string; parameters?: { retry_after?: number } };
    if (data.ok) return data.result as T;
    const retryAfterMs = (data.parameters?.retry_after ?? Infinity) * 1000;
    if (res.status !== 429 || wait === undefined || !inTime(retryAfterMs)) throw new Error(`Telegram ${method} failed: ${data.description ?? res.status}`);
    console.warn(`[munshi] Telegram ${method}: asked to wait ${retryAfterMs / 1000} s, then trying again`);
    await pause(retryAfterMs);
  }
}

let cachedUsername: string | undefined;

/** The bot's @username, for t.me deep links. */
export async function botUsername() {
  cachedUsername ??= (await call<{ username: string }>("getMe", {})).username;
  return cachedUsername;
}

async function downloadFile(fileId: string, mimeType: string): Promise<Blob> {
  const file = await call<{ file_path?: string; file_size?: number }>("getFile", { file_id: fileId });
  if (!file.file_path) throw new Error("Telegram returned no file path");
  if ((file.file_size ?? 0) > MAX_DOWNLOAD_BYTES) throw new Error("Voice note is larger than 20 MB");
  const res = await fetch(`https://api.telegram.org/file/bot${telegramToken()}/${file.file_path}`);
  if (!res.ok) throw new Error(`Telegram file download ${res.status}`);
  return new Blob([await res.arrayBuffer()], { type: mimeType });
}

// --- Incoming updates (the parts Munshi uses) -------------------------------------------

type Chat = { id: number; type: string };
type User = { id: number; first_name?: string; last_name?: string; username?: string };
type AudioFile = { file_id: string; mime_type?: string; file_size?: number };
type PhotoSize = { file_id: string; width: number; height: number; file_size?: number };
type DocumentFile = { file_id: string; file_name?: string; mime_type?: string; file_size?: number };

export type TelegramUpdate = {
  update_id: number;
  message?: { message_id: number; chat: Chat; from?: User; text?: string; voice?: AudioFile; audio?: AudioFile; photo?: PhotoSize[]; document?: DocumentFile };
  callback_query?: { id: string; from: User; data?: string; message?: { message_id: number; chat: Chat; text?: string } };
};

const nameOf = (user?: User) => [user?.first_name, user?.last_name].filter(Boolean).join(" ") || user?.username;

/** Turns an update into an Inbound, or null for anything Munshi ignores (groups, edits, joins). */
export function telegramInbound(update: TelegramUpdate): Inbound | null {
  const base = { channel: "telegram" as const, updateId: String(update.update_id) };

  const message = update.message;
  if (message) {
    if (message.chat.type !== "private") return null; // Munshi only works in a 1:1 chat with the owner
    const common = { ...base, chatId: String(message.chat.id), profileName: nameOf(message.from) };
    const start = /^\/start\s+([A-Za-z0-9_-]{6,64})$/.exec(message.text?.trim() ?? "");
    if (start) return { ...common, kind: "link", code: start[1]! };
    if (message.text) return { ...common, kind: "text", text: message.text };
    const audio = message.voice ?? message.audio;
    if (audio) {
      const mimeType = audio.mime_type ?? "audio/ogg";
      return { ...common, kind: "voice", filename: mimeType.includes("mpeg") ? "voice.mp3" : "voice.ogg", download: () => downloadFile(audio.file_id, mimeType) };
    }
    // Telegram sends each photo in several sizes; bills need the sharpest one.
    const photo = message.photo?.at(-1);
    if (photo) return { ...common, kind: "image", filename: "bill.jpg", download: () => downloadFile(photo.file_id, "image/jpeg") };
    // A photo sent "as a file" keeps full quality. Document AI also reads PDFs.
    const file = message.document;
    if (file?.mime_type && /^(image\/(jpeg|png)|application\/pdf)$/.test(file.mime_type)) {
      const mimeType = file.mime_type;
      return { ...common, kind: "image", filename: file.file_name ?? "bill", download: () => downloadFile(file.file_id, mimeType) };
    }
    return { ...common, kind: "unsupported" };
  }

  const query = update.callback_query;
  const decision = query?.data ? parseDecisionPayload(query.data) : null;
  if (query && decision && query.message?.chat.type === "private") {
    const chatId = String(query.message.chat.id);
    const original = query.message;
    return {
      ...base,
      chatId,
      profileName: nameOf(query.from),
      kind: "decision",
      ...decision,
      acknowledge: async (result) => {
        const label = { approved: "✅ Approved", denied: "❌ Cancelled", stale: "Already handled" }[result];
        await Promise.all([
          call("answerCallbackQuery", { callback_query_id: query.id, text: label }, "never").catch(() => {}),
          // Replace the buttons with the outcome, so the same request can't be tapped twice.
          call("editMessageText", { chat_id: chatId, message_id: original.message_id, text: `${original.text ?? ""}\n\n${label}` }).catch(() => {}),
        ]);
      },
    };
  }
  return null;
}

// --- Replies -----------------------------------------------------------------------------

/**
 * Approvals that are safe to send twice: bills, restock asks and reminder lists are each claimed
 * once when answered (in the database, or by the waiting workflow), so a tap on a second copy finds
 * nothing left to do. An approval the agent asked for in chat isn't: it stays open until the turn it
 * started is saved, seconds later, and until then a tap on a second copy would pay a supplier twice.
 */
const ANSWERED_ONCE = /^(bill|rst|rem)-/;

export const telegramSender: ChannelSender = {
  async sendText(chatId, text, buttons) {
    await call("sendMessage", {
      chat_id: chatId,
      text: text.slice(0, 4096),
      link_preview_options: { is_disabled: true },
      ...(buttons?.length ? { reply_markup: { inline_keyboard: buttons.map((b) => [{ text: b.text, url: b.url }]) } } : {}),
    });
  },

  async sendVoice(chatId, mp3) {
    // sendVoice accepts OGG/Opus, MP3 or M4A and shows it as a playable voice message.
    const form = new FormData();
    form.append("chat_id", chatId);
    form.append("voice", new Blob([mp3 as Uint8Array<ArrayBuffer>], { type: "audio/mpeg" }), "munshi.mp3");
    await call("sendVoice", form);
  },

  async sendPhoto(chatId, png, caption) {
    const form = new FormData();
    form.append("chat_id", chatId);
    form.append("caption", caption.slice(0, 1024));
    form.append("photo", new Blob([png as Uint8Array<ArrayBuffer>], { type: "image/png" }), "munshi-qr.png");
    await call("sendPhoto", form);
  },

  async sendApproval(chatId, prompt, approvalId, labels = { yes: "✅ Haan, bhejo", no: "❌ Nahi" }) {
    const message = {
      chat_id: chatId,
      text: prompt,
      reply_markup: {
        inline_keyboard: [
          [
            { text: labels.yes, callback_data: decisionPayload(approvalId, true), style: "success" },
            { text: labels.no, callback_data: decisionPayload(approvalId, false), style: "danger" },
          ],
        ],
      },
    };
    await call("sendMessage", message, ANSWERED_ONCE.test(approvalId) ? "always" : "if-never-sent");
  },

  async showWorking(chatId, kind) {
    await call("sendChatAction", { chat_id: chatId, action: kind === "voice" ? "record_voice" : "typing" }, "never").catch(() => {});
  },
};
