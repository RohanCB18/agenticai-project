"use client";

// "Bento Card Payment" by shadcn-studio (clevision), from 21st.dev
// (https://21st.dev/r/clevision/shadcn-studio-bento-cards-72). Adapted for Munshi's Suppliers page,
// in the khata look: one payment open like a page, with its status chip, the steps it went
// through, the amount and a "Paid" stamp, and the recent payments beside it to pick from. The
// original plays a made-up invoice on a 12 s loop; here every step comes from the payment itself
// (supplier_payouts, or money the owner gave by hand), so nothing moves unless something happened.

import { type ReactNode, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { CalendarDays, Check, X } from "lucide-react";
import { NumberTicker } from "@/components/ui/motion";
import { cn } from "@/lib/utils";

/** paying: Cashfree is moving it from the balance. waiting: a payment page the owner hasn't paid. */
export type PaymentStatus = "paying" | "waiting" | "paid" | "failed" | "returned";

export type SupplierPayment = {
  id: string;
  supplier: string;
  /** Written out already, "₹1,462" or "₹5,762.40". */
  amount: string;
  /** "25 Dec", in India's time. */
  day: string;
  /** How the money went: "From your Cashfree balance", "On a Cashfree payment page", "You paid this yourself". */
  how: string;
  /** Given by the owner outside Munshi (cash, their own UPI app, a cheque) and told to Munshi. */
  byHand: boolean;
  status: PaymentStatus;
  /** The chip: "Paid", "On its way", "Waiting for you to pay", "Paid in cash". */
  label: string;
  orderRef: string | null;
  /** What the order was for: "Rava 30 kg, Eggs 2 dozen". */
  goods: string | null;
  /** Null when there is no order to deliver. */
  delivered: boolean | null;
  /** The UTR of a paid transfer, or Cashfree's reason it failed. */
  note: string | null;
  /** "Pay now" for a waiting page, "Try again" for one that failed. */
  action?: ReactNode;
};

export interface SupplierPaymentCardProps {
  payments: SupplierPayment[];
  /** Orders not paid yet, in paise. */
  toPayPaise: number;
  /** Every payment to a supplier this month, Cashfree and by hand, in paise. */
  paidThisMonthPaise: number;
  className?: string;
}

type StepState = "done" | "now" | "todo" | "bad";
type Step = { label: string; state: StepState; paid?: boolean };

const TONE: Record<PaymentStatus, string> = {
  paid: "bg-success-soft text-success",
  paying: "bg-warn-soft text-warn",
  waiting: "bg-warn-soft text-warn",
  failed: "bg-danger-soft text-danger",
  returned: "bg-danger-soft text-danger",
};

/** The steps a payment went through, from what Munshi knows of it and nothing more. */
export function stepsOf(p: SupplierPayment): Step[] {
  if (p.byHand) {
    return [
      { label: "Given by you", state: "done" },
      { label: "In the khata", state: "done", paid: true },
    ];
  }
  const ended = p.status === "paid" || p.status === "failed" || p.status === "returned";
  const steps: Step[] = [
    { label: p.orderRef ? "Ordered" : "You said yes", state: "done" },
    { label: p.status === "waiting" ? "Page sent" : "Paying", state: ended ? "done" : "now" },
    p.status === "failed"
      ? { label: "Not paid", state: "bad" }
      : p.status === "returned"
        ? { label: "Returned", state: "bad" }
        : { label: "Paid", state: p.status === "paid" ? "done" : "todo", paid: true },
  ];
  if (p.delivered !== null) steps.push({ label: "Delivered", state: p.delivered ? "done" : "todo" });
  return steps;
}

function StepMark({ step }: { step: Step }) {
  const ink = step.paid ? "border-success bg-success" : "border-accent bg-accent";
  return (
    <span
      className={cn(
        "flex shrink-0 items-center gap-1.5 text-[13px] font-medium whitespace-nowrap transition-colors duration-300",
        step.state === "todo" ? "text-muted" : step.state === "bad" ? "text-danger" : "text-ink",
      )}
    >
      <i
        className={cn(
          "grid size-4 shrink-0 place-items-center rounded-full border-2 text-white transition-[background-color,border-color] duration-300",
          step.state === "done" && ink,
          step.state === "todo" && "border-line",
          step.state === "bad" && "border-danger bg-danger",
          step.state === "now" && "border-warn border-t-transparent motion-safe:animate-[spin_0.9s_linear_infinite]",
        )}
      >
        {step.state === "done" && <Check size={9} strokeWidth={3.6} />}
        {step.state === "bad" && <X size={9} strokeWidth={3.6} />}
      </i>
      {step.label}
    </span>
  );
}

function Stepper({ steps }: { steps: Step[] }) {
  return (
    <ol className="flex min-w-0 items-center gap-1.5" aria-label="Where this payment is">
      {steps.map((step, i) => {
        // A line fills only when the steps on both its ends were reached: goods can come before the money.
        const reached = (s: Step | undefined) => s?.state === "done" || s?.state === "bad";
        const filled = i > 0 && reached(step) && reached(steps[i - 1]);
        return (
          <li key={step.label} className={cn("flex min-w-0 items-center gap-1.5", i > 0 && "flex-1")}>
            {i > 0 && (
              <span className="relative h-0.5 min-w-3 flex-1 overflow-hidden rounded-sm bg-line" aria-hidden="true">
                <span
                  className={cn(
                    "absolute inset-0 origin-left motion-safe:transition-transform motion-safe:duration-500",
                    step.state === "bad" ? "bg-danger" : step.paid ? "bg-success" : "bg-accent",
                    filled ? "scale-x-100" : "scale-x-0",
                  )}
                />
              </span>
            )}
            <StepMark step={step} />
          </li>
        );
      })}
    </ol>
  );
}

const initial = (name: string) => [...name][0]?.toUpperCase() ?? "?";

function Initial({ name, size }: { name: string; size: "sm" | "md" }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center rounded-lg bg-marigold font-bold text-bahi-deep",
        size === "md" ? "size-9 text-lg" : "size-7 text-sm",
      )}
    >
      {initial(name)}
    </span>
  );
}

/** One payment, open like a page of the khata. */
function PaymentPage({ payment }: { payment: SupplierPayment }) {
  const reduce = useReducedMotion();
  const steps = stepsOf(payment);
  const stamped = payment.status === "paid";
  return (
    <article className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-line border-l-[3px] border-l-bahi bg-surface">
      <header className="flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-4 py-2 text-sm">
        <span className="font-semibold">Payment</span>
        <span className="text-muted">{payment.orderRef ? `for order ${payment.orderRef}` : payment.byHand ? "told to Munshi" : "not for one order"}</span>
        <span className={cn("ml-auto inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap", TONE[payment.status])}>
          <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
          {payment.label}
        </span>
      </header>

      <div className="flex flex-1 flex-col gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <Initial name={payment.supplier} size="md" />
          <div className="min-w-0">
            <p className="truncate font-medium">{payment.supplier}</p>
            <p className="truncate text-sm text-muted">{payment.how}</p>
          </div>
          <span className="ml-auto flex shrink-0 items-center gap-1 text-sm text-muted">
            <CalendarDays className="size-3.5" aria-hidden="true" />
            {payment.day}
          </span>
        </div>

        <div className="relative min-w-0 pr-20">
          <p className="font-display text-3xl leading-tight font-semibold tabular-nums">{payment.amount}</p>
          {payment.goods && <p className="text-pretty text-[15px] text-muted">{payment.goods}</p>}
          {stamped && (
            <motion.span
              key={payment.id}
              initial={reduce ? false : { opacity: 0, scale: 1.7, rotate: -8 }}
              animate={{ opacity: 0.9, scale: 1, rotate: -8 }}
              transition={{ type: "spring", stiffness: 520, damping: 22 }}
              className="absolute top-1 right-1 rounded-md border-2 border-success px-2.5 py-0.5 font-display text-lg leading-none font-bold text-success"
            >
              Paid
            </motion.span>
          )}
        </div>

        <Stepper steps={steps} />
      </div>

      <footer className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2 border-t border-line px-4 py-2">
        <span className="min-w-0 flex-1 text-sm text-pretty text-muted">{payment.note ?? footerText(payment)}</span>
        {payment.action}
      </footer>
    </article>
  );
}

function footerText(p: SupplierPayment) {
  if (p.byHand) return "You gave this yourself. It came off what you owe.";
  if (p.status === "waiting") return "Pay on the Cashfree page, and Cashfree sends it on.";
  if (p.status === "paying") return "Leaving your Cashfree balance now.";
  if (p.delivered === false) return "Paid. The goods haven't come yet.";
  return "Paid.";
}

export function SupplierPaymentCard({ payments, toPayPaise, paidThisMonthPaise, className }: SupplierPaymentCardProps) {
  // A page still waiting to be paid opens first, so its "Pay now" is one look away.
  const [openId, setOpenId] = useState(() => (payments.find((p) => p.status === "waiting") ?? payments[0])?.id);
  const open = payments.find((p) => p.id === openId) ?? payments[0];
  if (!open) return null;

  return (
    <div className={cn("@container", className)}>
      <div className="flex flex-col gap-3 @[640px]:flex-row">
        <PaymentPage payment={open} />

        <aside className="flex min-w-0 flex-col gap-3 @[640px]:w-[250px] @[640px]:shrink-0">
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg bg-raised px-3 py-2 ring-1 ring-line ring-inset">
              <p className="text-xs text-muted">To pay</p>
              <NumberTicker value={toPayPaise} kind="inr" className="font-display text-lg font-semibold" />
            </div>
            <div className="rounded-lg bg-raised px-3 py-2 ring-1 ring-line ring-inset">
              <p className="text-xs text-muted">Paid this month</p>
              <NumberTicker value={paidThisMonthPaise} kind="inr" className="font-display text-lg font-semibold" />
            </div>
          </div>

          <div className="flex items-baseline justify-between text-sm">
            <span className="font-medium">Recent payments</span>
            <span className="text-muted">{payments.length}</span>
          </div>
          <ul className="-mx-1 flex flex-col">
            {payments.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  aria-pressed={p.id === open.id}
                  onClick={() => setOpenId(p.id)}
                  className={cn(
                    "flex w-full min-w-0 items-center gap-2.5 rounded-lg px-1 py-1.5 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent",
                    p.id === open.id ? "bg-accent-soft/60" : "hover:bg-accent-soft/30",
                  )}
                >
                  <Initial name={p.supplier} size="sm" />
                  <span className="flex min-w-0 flex-1 flex-col leading-tight">
                    <span className="truncate text-sm font-medium">{p.amount}</span>
                    <span className="truncate text-xs text-muted">
                      {p.day} · {p.goods ?? p.supplier}
                    </span>
                  </span>
                  <span className={cn("shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap", TONE[p.status])}>{shortLabel(p)}</span>
                </button>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}

/** The list's chip: a word or two, the page says the rest. */
function shortLabel(p: SupplierPayment) {
  if (p.byHand) return "By you";
  return { paid: "Paid", paying: "On its way", waiting: "To pay", failed: "Not paid", returned: "Returned" }[p.status];
}
