import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BILL_APPROVAL_PREFIX } from "@/lib/bills";
import { RESTOCK_APPROVAL_PREFIX } from "@/lib/restock";
import { REMINDER_APPROVAL_PREFIX } from "@/workflows/reminder-hook";
import { telegramInbound, telegramSender, telegramWebhookSecret, verifyTelegramSecret } from "./telegram";
import { decisionPayload, parseDecisionPayload } from "./types";

const chat = { id: 700000001, type: "private" };
const from = { id: 700000001, first_name: "Lakshmi", last_name: "R" };

describe("Telegram webhook secret", () => {
  it("is a valid secret_token and only the bot's own value passes", () => {
    const secret = telegramWebhookSecret("123:abc");
    expect(secret).toMatch(/^[A-Za-z0-9_-]{1,256}$/);
    expect(verifyTelegramSecret(secret, "123:abc")).toBe(true);
    expect(verifyTelegramSecret(secret, "123:other")).toBe(false);
    expect(verifyTelegramSecret(null, "123:abc")).toBe(false);
  });
});

describe("telegramInbound", () => {
  it("reads a deep-link /start as a link code", () => {
    const inbound = telegramInbound({ update_id: 1, message: { message_id: 1, chat, from, text: "/start Abc_123-xyzABC456defGHI" } });
    expect(inbound).toMatchObject({ kind: "link", code: "Abc_123-xyzABC456defGHI", chatId: "700000001", profileName: "Lakshmi R", updateId: "1" });
  });

  it("treats a bare /start and normal text as text", () => {
    expect(telegramInbound({ update_id: 2, message: { message_id: 2, chat, from, text: "/start" } })).toMatchObject({ kind: "text", text: "/start" });
    expect(telegramInbound({ update_id: 3, message: { message_id: 3, chat, from, text: "Ramesh ne 450 liya" } })).toMatchObject({ kind: "text" });
  });

  it("reads voice notes", () => {
    const inbound = telegramInbound({ update_id: 4, message: { message_id: 4, chat, from, voice: { file_id: "f1", mime_type: "audio/ogg" } } });
    expect(inbound).toMatchObject({ kind: "voice", filename: "voice.ogg" });
  });

  it("takes the largest size of a photo", () => {
    const inbound = telegramInbound({
      update_id: 8,
      message: { message_id: 8, chat, from, photo: [{ file_id: "small", width: 90, height: 90 }, { file_id: "big", width: 1280, height: 960 }] },
    });
    expect(inbound).toMatchObject({ kind: "image", filename: "bill.jpg" });
  });

  it("accepts a bill sent as an image or PDF file, not other files", () => {
    const send = (mime_type: string) => telegramInbound({ update_id: 9, message: { message_id: 9, chat, from, document: { file_id: "f", file_name: "bill.pdf", mime_type } } });
    expect(send("application/pdf")).toMatchObject({ kind: "image", filename: "bill.pdf" });
    expect(send("image/png")).toMatchObject({ kind: "image" });
    expect(send("application/zip")).toMatchObject({ kind: "unsupported" });
  });

  it("reads approval taps", () => {
    const inbound = telegramInbound({
      update_id: 5,
      callback_query: { id: "q1", from, data: decisionPayload("aitxt-ABCDEFGHIJKLMNOPQRSTUVWX", true), message: { message_id: 9, chat, text: "Send?" } },
    });
    expect(inbound).toMatchObject({ kind: "decision", approvalId: "aitxt-ABCDEFGHIJKLMNOPQRSTUVWX", approved: true, chatId: "700000001" });
  });

  it("ignores groups and unknown button data", () => {
    expect(telegramInbound({ update_id: 6, message: { message_id: 6, chat: { id: -1, type: "group" }, from, text: "hi" } })).toBeNull();
    expect(telegramInbound({ update_id: 7, callback_query: { id: "q2", from, data: "rm -rf", message: { message_id: 1, chat } } })).toBeNull();
  });
});

describe("decision payloads", () => {
  it("fit Telegram's 64-byte callback_data limit and round-trip", () => {
    const payload = decisionPayload("aitxt-ABCDEFGHIJKLMNOPQRSTUVWX", false);
    expect(Buffer.byteLength(payload)).toBeLessThanOrEqual(64);
    expect(parseDecisionPayload(payload)).toEqual({ approvalId: "aitxt-ABCDEFGHIJKLMNOPQRSTUVWX", approved: false });
  });
});

/** What fetch throws when no answer came: the reason is only in the cause. */
const dropped = (code: string) => new TypeError("fetch failed", { cause: Object.assign(new Error(code), { code }) });
const answer = (body: object, status = 200) => Response.json(body, { status });
const sentOk = () => answer({ ok: true, result: {} });

describe("sending when the connection drops", () => {
  const fetchMock = vi.fn<typeof fetch>();
  /** Runs a send to its end, waits included, and gives back its error if it failed. */
  const finish = async (sending: Promise<void>) => {
    const ended = sending.then(() => null, (error: unknown) => error as Error);
    await vi.runAllTimersAsync();
    return ended;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:abc");
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("sends the same message again after a dropped connection", async () => {
    fetchMock.mockRejectedValueOnce(dropped("ECONNRESET")).mockResolvedValueOnce(sentOk());
    expect(await finish(telegramSender.sendText("7", "🚚 Delivery arrived"))).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]).toEqual(fetchMock.mock.calls[0]);
  });

  it("gives up after three tries, with the last error", async () => {
    const last = dropped("ECONNRESET");
    fetchMock.mockRejectedValueOnce(dropped("ECONNRESET")).mockRejectedValueOnce(dropped("UND_ERR_SOCKET")).mockRejectedValueOnce(last);
    const started = Date.now();
    expect(await finish(telegramSender.sendText("7", "hi"))).toBe(last);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(Date.now() - started).toBe(2_500);
  });

  it("tries a connection that can't be made once more, not for half a minute", async () => {
    fetchMock.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10_600)); // Node's own limit, as measured
      throw dropped("UND_ERR_CONNECT_TIMEOUT");
    });
    expect(await finish(telegramSender.sendText("7", "hi"))).toBeInstanceOf(TypeError);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    [400, "Bad Request: chat not found"],
    [403, "Forbidden: bot was blocked by the user"],
    [500, "Internal Server Error"],
  ])("takes a %i from Telegram as final", async (status, description) => {
    fetchMock.mockImplementation(async () => answer({ ok: false, error_code: status, description }, status));
    expect((await finish(telegramSender.sendText("7", "hi")))?.message).toBe(`Telegram sendMessage failed: ${description}`);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  const tooMany = (seconds?: number) =>
    answer({ ok: false, error_code: 429, description: "Too Many Requests", ...(seconds === undefined ? {} : { parameters: { retry_after: seconds } }) }, 429);

  it("waits as long as Telegram asks when that is short", async () => {
    fetchMock.mockResolvedValueOnce(tooMany(4)).mockResolvedValueOnce(sentOk());
    const started = Date.now();
    expect(await finish(telegramSender.sendText("7", "hi"))).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(Date.now() - started).toBe(4_000);
  });

  it.each([[60], [undefined]])("doesn't wait when Telegram asks for %s seconds", async (seconds) => {
    fetchMock.mockImplementation(async () => tooMany(seconds));
    expect((await finish(telegramSender.sendText("7", "hi")))?.message).toContain("Too Many Requests");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("doesn't hold a turn up for the typing hint", async () => {
    fetchMock.mockRejectedValue(dropped("ECONNRESET"));
    expect(await finish(telegramSender.showWorking!("7", "typing"))).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("tries again to take the buttons off an answered request", async () => {
    const buttons: string[] = [];
    fetchMock.mockImplementation(async (url) => {
      const method = String(url).split("/").at(-1)!;
      buttons.push(method);
      if (buttons.filter((m) => m === method).length === 1) throw dropped("ECONNRESET");
      return sentOk();
    });
    const inbound = telegramInbound({ update_id: 1, callback_query: { id: "q", from, data: "y:bill-1", message: { message_id: 9, chat, text: "Add?" } } });
    if (inbound?.kind !== "decision") throw new Error("not a decision");
    expect(await finish(inbound.acknowledge!("approved"))).toBeNull();
    expect(buttons.sort()).toEqual(["answerCallbackQuery", "editMessageText", "editMessageText"]);
  });

  describe("approval buttons", () => {
    const CHAT_APPROVAL = "aitxt-ABCDEFGHIJKLMNOPQRSTUVWX";

    // Two copies of these would be two payments if both were tapped while the first was still running.
    it.each(["ECONNRESET", "UND_ERR_SOCKET", "ETIMEDOUT"])("a chat approval isn't sent again after %s: Telegram may have it", async (code) => {
      fetchMock.mockRejectedValueOnce(dropped(code)).mockResolvedValue(sentOk());
      expect(await finish(telegramSender.sendApproval("7", "Pay?", CHAT_APPROVAL))).toBeInstanceOf(TypeError);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it.each(["UND_ERR_CONNECT_TIMEOUT", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"])("a chat approval is sent again after %s: it never left", async (code) => {
      fetchMock.mockRejectedValueOnce(dropped(code)).mockResolvedValueOnce(sentOk());
      expect(await finish(telegramSender.sendApproval("7", "Pay?", CHAT_APPROVAL))).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("a chat approval Telegram turned away for now is sent again", async () => {
      fetchMock.mockResolvedValueOnce(tooMany(1)).mockResolvedValueOnce(sentOk());
      expect(await finish(telegramSender.sendApproval("7", "Pay?", CHAT_APPROVAL))).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    // The real prefixes, so renaming one fails here instead of quietly losing its second try.
    it.each([BILL_APPROVAL_PREFIX, RESTOCK_APPROVAL_PREFIX, REMINDER_APPROVAL_PREFIX])("a %s approval is sent again: it can be answered only once", async (prefix) => {
      fetchMock.mockRejectedValueOnce(dropped("ECONNRESET")).mockResolvedValueOnce(sentOk());
      expect(await finish(telegramSender.sendApproval("7", "OK?", `${prefix}1`))).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });
});

describe("a real dropped connection", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("is noticed, and the whole photo is sent again", async () => {
    const bodies: Buffer[] = [];
    let requests = 0;
    const server = createServer((req, res) => {
      if (++requests === 1) return void req.socket.resetAndDestroy();
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        bodies.push(Buffer.concat(chunks));
        res.setHeader("content-type", "application/json").end(JSON.stringify({ ok: true, result: {} }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => realFetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, init));
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:abc");
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const png = Uint8Array.from({ length: 5_000 }, (_, i) => i % 251);
      await telegramSender.sendPhoto("7", png, "Ramesh: ₹450");
      expect(requests).toBe(2);
      expect(bodies[0]!.includes(Buffer.from(png))).toBe(true);
      expect(bodies[0]!.includes("Ramesh: ₹450")).toBe(true);
      // The log names the reason, never the address: that has the bot's token in it.
      expect(warned.mock.calls).toEqual([[expect.stringMatching(/^\[munshi\] Telegram sendPhoto: try 1 got no answer \(\w+\), trying again$/)]]);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});
