# Munshi: what it does, how to test it, how to explain it

Live app: https://agenticai-project.vercel.app · Wholesaler agent: https://munshi-wholesaler.vercel.app
Payments run in **Cashfree's sandbox** (test money). Sarvam is the main AI model.

---

## 1. The 30-second pitch

> Munshi is a voice-first AI back office for Indian supermarkets. The owner talks to it on Telegram or
> the web, in Hindi, Kannada, Tamil, Bengali or English, and it keeps the khata (credit book), collects
> money over UPI, tracks stock from the billing counter and the online store, reorders from the
> wholesaler's own AI agent when stock runs low, pays the supplier, and answers GST questions with
> citations from the official notifications. Nothing that moves money happens without the owner's "haan".

**The problem:** supermarket billing software already spots low stock, but everything after that
(noticing it away from the back office, getting the owner's OK, ordering, paying the supplier, chasing
customers' udhaar) is manual, and owners would rather speak than type, in their own language.

**Why it's interesting technically:** it uses almost every agentic-AI building block in one real product.
See the map in section 5.

---

## 2. Before you start

| You need | Where |
|---|---|
| A signed-in shop | https://agenticai-project.vercel.app/login (your shop: RCB general stores) |
| Telegram linked | Dashboard → Telegram card → Link. Most agent features are best tested there. |
| A few customers and products | Dashboard → Online store → "Add a supermarket's range" adds 24 products |
| Langfuse open in another tab | https://cloud.langfuse.com → your project → **Tracing** |

Tip: do one feature at a time and watch Langfuse after each, so you see what the agent did.

---

## 3. Features and how to test each

Each feature has: **Try**, what you do. **Expect**, what should happen. **Explain it as**, how to talk about it in an interview.

### A. Sign-in and accounts

**A1. Google and GitHub sign-in (OAuth 2.0 + PKCE)**
- Try: in a private window, Login → Continue with Google (then GitHub).
- Expect: Google's page, then back to Munshi's dashboard (or Welcome page for a new account).
- Explain it as: Google and GitHub are the identity providers; Supabase is the OAuth client to them and
  the authorization server for Munshi; PKCE protects the returned code. Note: the Google app is in
  "Testing" mode, so only test users you added can sign in until it's published.

**A2. Email code (one-time password)**
- Try: Login → Email code → your email → Email me a code → type the 6 digits.
- Expect: an email from your Gmail with a big code; signed in. The code also works if you read it on your
  phone and type it on the laptop. The link in the email works only in the same browser.
- Explain it as: Supabase generates, hashes, expires (1 hour) and checks the code; Munshi calls
  `signInWithOtp` and `verifyOtp`. Custom SMTP (Gmail) was needed to edit the template.

**A3. Password and new shop**
- Try: Login → New shop tab, then the Password tab.
- Expect: account created, Welcome page asks the shop name and language.

**A4. API tokens (JWT) for other programs**
- Try: Dashboard → Settings → create a token, then in PowerShell:
  `curl.exe -H "Authorization: Bearer <token>" https://agenticai-project.vercel.app/api/v1/balances`
  Also try `/api/v1/me` and `/api/v1/products?low=1`. Then revoke the token and repeat.
- Expect: your shop's data as JSON; after revoking, 401 "revoked or has expired".
- Explain it as: HS256 JWTs signed by Munshi (not Supabase), read-only scope, expiry, revocable by a
  database row, constant-time signature check, rejects `alg: none`.

### B. The agent: talking to Munshi (Telegram or Dashboard → Chat)

**B1. Udhaar (credit) and payments**
- Try: "Ramesh ko 450 udhaar diya", then "Ramesh ne 200 diye", then "Ramesh ka kitna baaki hai?"
- Expect: each change ends with a receipt line built by code, e.g. `🧾 Udhaar: Ramesh ₹450 · owes ₹…`.
- Explain it as: tool calling. The model chooses a tool; code writes the ledger in paise and builds the
  receipt, so the model can't claim something it didn't do.

**B2. Guards against wrong or double entries**
- Try: send "Ramesh ko 450 udhaar diya" twice within a minute.
- Expect: the second time Munshi asks if it's a new entry instead of saving it again.
- Try: "bijli ka bill 800 nahi 600 tha, theek kar do" after recording an ₹800 expense.
- Expect: `🧾 Fixed: Expense ₹800 → ₹600`.
- Explain it as: duplicate check in the tool, and `correctEntry` with the old value kept in the audit log.

**B3. Specialist desks (multi-agent routing)**
- Try: a mix: "Akki eshtu ide?" (Kannada: how much rice?), "Suresh ko payment link bhejo", "hello".
- Expect: right answers each time; in Langfuse each trace shows which desk took it (khata, collections,
  stock or general).
- Explain it as: an orchestrator (one fast Sarvam call) routes to a desk with only its own tools and
  rules; desks can hand off once. Eval: 78/78 right tool, 0 wrong writes.

**B4. Voice in and out**
- Try: send a Telegram voice note in Hindi or Kannada ("Suresh ne teen sau rupaye diye"), or tap the mic
  in the web chat.
- Expect: it's understood, recorded, and you get a spoken reply in the same language.
- Explain it as: Sarvam Saaras v4 speech-to-text (biased toward the shop's own names), Bulbul v3
  text-to-speech. Kannada end-to-end test: 29/29.

**B5. Collecting money: payment link with approval**
- Try: "Suresh ko payment link bhejo" (the customer needs a phone number: "Suresh ka number 98xxxxxxxx").
- Expect: Haan / Nahi buttons showing the amount from the khata; after Haan, a Cashfree link. Pay it with
  the sandbox Net Banking test bank → Telegram says it was paid and the khata updates.
- Explain it as: human-in-the-loop approval (HMAC-signed), Cashfree webhook with signature check, one
  settlement path so a payment reported twice is recorded once.

**B6. QR at the counter**
- Try: "Ramesh ke liye QR dikhao".
- Expect: an exact-amount UPI QR tied to Ramesh's khata.

**B7. Customer history and payment habits**
- Try: "Ramesh ne pichhle mahine kya liya?", "Ramesh kab pay karta hai?"
- Expect: entries with totals; habits worked out from real payments (says so if fewer than 3).

**B8. Memory that learns**
- Try: "Fatima har Saturday subah aati hai, unko Hindi mein message karna". Later, in a new message:
  "Fatima ko reminder kaise bhejun?"
- Expect: it recalls "Hindi, Saturday morning". It refuses to "remember" amounts (the ledger owns money).
- Explain it as: Mem0-style add/update/delete after each turn, stored in Supabase with embeddings
  (gte-small), recalled by meaning; guardrails in plain code.

**B9. Charts made in a sandbox**
- Try: "Is mahine ki sale chart mein dikhao".
- Expect: a bar chart image in about 10 seconds.
- Explain it as: the model writes Python (pandas, matplotlib); it runs in an isolated Vercel Sandbox
  microVM with no network and no secrets; numbers come from the khata, not the model.

### C. Stock, store and counter

**C1. Stock by voice and low-stock alerts**
- Try: "Rice 10 kg pe alert karna", "Sugar 2 kg bik gaya", "kya khatam ho raha hai?"
- Expect: stock changes with receipts; low items listed.

**C2. Counter billing (the till)**
- Try: Dashboard → Counter: tap products, pay by Cash, then make a UPI bill and pay its QR with the test bank.
- Expect: stock goes down; "Running low: …" appears; UPI bill marks itself paid.
- Explain it as: the bill is the stock movement (perpetual inventory), recorded once in one database
  transaction (`settle_counter_sale`).

**C3. Online store**
- Try: Dashboard → Online store → Open the store, then open `/shop/<your-shop>` on your phone and order
  (cash on delivery is quickest).
- Expect: "🛒 New online order …" on Telegram, stock goes down, and a restock ask if something got low.
- Explain it as: public page, nothing trusted from the browser (server prices every line, caps order
  size, rate-limits).

### D. Restocking from the wholesaler's agent (A2A) and paying the supplier

**D1. Proactive restock ask**
- Try: buy enough on the online store (or counter) to push an item below its alert level.
- Expect: within about a minute, on Telegram: what's low, "🧠 I looked into it", what the restock agent would
  order with a reason for each item, the total, delivery slot, Haan / Nahi. If the item is already on its way
  or doesn't sell: "I'd wait for now", with the reason. The dashboard's "What Munshi did" shows what it checked.
- Explain it as: A2A (Agent2Agent protocol): Munshi (TypeScript) asks Sharma Traders' agent (Python,
  LangGraph) for a quote; the quote is a signed JWT so no one can change prices.

**D2. One "haan" orders and pays**
- Try: tap Haan (or type "haan").
- Expect: order placed and supplier paid from the Cashfree balance (Payouts) → "✅ Paid … UTR …". If the
  balance can't pay, a Cashfree page to pay instead (Easy Split).
- Explain it as: an agent that acts, with the owner's approval as the gate; Payouts primary, Easy Split
  fallback; payouts recorded once when Cashfree confirms.

**D3. Delivery comes in by itself**
- Try: wait about 3 minutes after an order (demo setting).
- Expect: "🚚 Sharma Traders delivered order ST-… Added to stock: …".
- Explain it as: a durable Vercel Workflow sleeps and checks the wholesaler over A2A; it survives
  redeploys and crashes.

**D4. Ask the wholesaler in plain words**
- Try: "Sharma Traders se poocho ghee kab aayega" or "basmati hai kya?"
- Expect: the wholesaler's own Sarvam "order desk" answers (about 8 seconds).

**D5. Plan ahead (goal planning)**
- Try: "Weekend aa raha hai, stock tayyar karo".
- Expect: a plan based on what sold recently, then the usual quote and approval.

**D6. Pay a supplier directly**
- Try: "Sharma Traders ko 100 rupaye payment kar do" → Haan.
- Expect: a ₹100 approval (the amount you said, not the full due) → paid.

### E. GST

**E1. GST answers with sources (RAG)**
- Try: "Maggi pe kitna GST hai?", "chawal pe GST?"
- Expect: rate plus the official citation (notification, schedule, serial number).
- Explain it as: hybrid retrieval (vector + keyword + HSN code) over 1,372 official entries, with
  embeddings inside Supabase; measured on held-out questions: top-5 38/39, MRR 0.82.

**E2. Tag products with HSN and GST**
- Try: "Maggi ka HSN laga do", "baaki sab products ka HSN laga do". Then Dashboard → Products & GST.
- Expect: codes and rates copied from official entries with citations; asks when loose and packed differ.

**E3. Browser agent on the GST portal**
- Try: "Makhana ka HSN code kya hai?" (not in the indexed notifications).
- Expect: "checking the portal" now, and about 35 seconds later a Telegram message with what the official
  portal showed.
- Explain it as: computer/browser use: Sarvam drives headless Chromium (Playwright MCP) inside a sandbox
  whose network can only reach gst.gov.in.

**E4. Supplier bill photo**
- Try: send a photo of a supplier bill on Telegram.
- Expect: lines read, arithmetic checked, GST overcharges flagged with the official rate, Approve to add stock.
- Explain it as: the bill never reaches the agent (prompt-injection safety); code checks it.

### F. Automation running on its own

**F1. Evening udhaar reminders**
- Try: send `/reminders` on Telegram (it also runs every evening at 7 pm).
- Expect: a list of who's due with reasons; Haan sends each a payment link with a WhatsApp share button.
- Explain it as: deterministic "who is due" in code, a durable workflow that waits up to 12 hours for the
  tap, one list per shop per day.

### G. Munshi inside Claude (MCP server)

**G1. Connect Claude to your khata**
- Try: Claude → Settings → Connectors → Add custom connector →
  `https://agenticai-project.vercel.app/api/mcp`, sign in, Allow. Then ask Claude "who owes me money?"
  and "show my khata".
- Expect: answers from your shop; `showKhata` shows an interactive card inside Claude.
- Explain it as: Munshi is a remote MCP server with OAuth 2.1 (Supabase as the authorization server);
  MCP Apps for the card; same tools and guards as the agent. If sign-in fails, Supabase's OAuth Server
  switch may be off (Authentication → OAuth Server).

### H. Dashboard (new look)

- Try: Dashboard home, Counter, Online store, Suppliers, Products & GST, Settings.
- Expect: live numbers, animated cards. The "Money in and out" chart, "What Munshi did" feed and new store
  product cards are on the `ui/21st-daily` preview branch, not yet on the live site.

---

## 4. Langfuse (observability): how to test it

1. Send Munshi anything on Telegram, e.g. "Ramesh ka kitna baaki hai?"
2. Open https://cloud.langfuse.com → your project → **Tracing**. The newest trace should be named after the
   channel (e.g. "telegram message").
3. Open it. You should see, in order:
   - the **router** call and which desk it picked,
   - each **model call** with the prompt, reply, tokens and time,
   - each **tool call** (e.g. `getBalances`) with its input and result.
4. Check the trace's **User** (your shop) and **Session** (the chat thread). Filter by them to see a whole
   conversation.
5. Send a voice note: the trace is tagged `voice`.
6. Look for traces tagged `retry:unbacked-claim`: that's the guard catching a reply that claimed a save
   without a tool call.

**Explain it as:** every agent run is a trace, grouped by shop and thread, so a wrong reply can be found
and read step by step. Spans are flushed in `after()` because a Vercel function freezes once it replies.
Traces contain customer names, so a real shop would self-host Langfuse (it's open source).

---

## 5. Agentic-AI concepts, mapped to where they are

| Concept | In Munshi |
|---|---|
| Agent loop + tool calling | Khata agent (AI SDK 7 `ToolLoopAgent`), receipts built by code |
| Multi-agent / handoffs | Orchestrator → khata, collections, stock, general desks; `handOff` |
| A2A (agent to agent) | Munshi ↔ Sharma Traders' LangGraph agent: quotes, orders, delivery, plain-language desk |
| MCP server + MCP Apps | `/api/mcp` with OAuth; `showKhata` interactive card in Claude |
| Browser / computer use | GST portal agent (Playwright MCP in a sandbox) |
| Sandboxed code execution | Charts (Vercel Sandbox, no network) |
| Memory | Mem0-style learned facts with embeddings; recall by meaning |
| RAG | GST notifications, hybrid search, held-out evaluation |
| Durable workflows | Udhaar reminders, delivery watcher, GST portal job (Vercel Workflow) |
| Voice | Sarvam Saaras (speech in) and Bulbul (speech out), Indian languages |
| Human approval | Signed Haan / Nahi approvals for every money movement |
| Guardrails | Claim guard, duplicate check, bill never reaches the model, network allow-lists |
| Observability | Langfuse traces per run, by shop and thread |
| Evals | Tool-routing eval 78/78, Kannada 29/29, RAG MRR 0.82, pay-supplier 9/9 |
| Auth | Google/GitHub OAuth, email OTP, own JWT API tokens, Row Level Security |
| Deployment | Vercel (two projects), Supabase (Postgres, pgvector, Edge Function) |

---

## 6. Honest limits (good to mention in an interview)

- **Claude fallback isn't active live:** there's no Anthropic key on Vercel, so if Sarvam fails, the
  fallback can't run. Add `ANTHROPIC_API_KEY` to turn it on.
- **Sandbox money:** all Cashfree payments are test mode.
- **Payouts webhook:** sometimes refused (signature); payments still complete because Munshi checks
  Cashfree itself.
- **QR in production** needs a ₹1 crore turnover Cashfree account; links work regardless.
- **WhatsApp** is built but off (needs Meta business keys).
- **Google sign-in** works only for listed test users until the app is published.
- **Demo delivery time** is set to 3 minutes on the wholesaler (normally next morning).
