"use client";

import { motion } from "motion/react";
import { useActionState, useState } from "react";
import { Landmark, ShieldCheck, Smartphone, UserPlus } from "lucide-react";
import { Alert, Card, CardHeader, button, field } from "@/components/ui/kit";
import { cn } from "@/lib/utils";
import { addPayoutAccount, type PayoutAccountState } from "./actions";

const label = "flex flex-col gap-1.5 text-sm font-medium";

export function PayoutAccountForm() {
  const [method, setMethod] = useState<"upi" | "bank">("upi");
  const [state, action, pending] = useActionState<PayoutAccountState, FormData>(
    addPayoutAccount,
    {},
  );

  return (
    <Card>
      <CardHeader
        icon={<UserPlus />}
        title="Add a supplier Munshi can pay"
        description="Munshi pays only accounts added here, and asks for your OK every time. It pays from your Cashfree balance; if the balance can't, you get a Cashfree payment page to pay instead."
      />
      <form
        action={action}
        className="flex flex-col gap-4 border-t border-line p-5"
      >
        <label className={label}>
          Supplier name, as on their orders
          <input
            name="name"
            required
            className={field}
            placeholder="Sharma Traders"
          />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={label}>
            Supplier&apos;s phone
            <input
              name="phone"
              required
              inputMode="tel"
              className={field}
              placeholder="98XXXXXXXX"
            />
          </label>
          <label className={label}>
            Supplier&apos;s GSTIN or PAN
            <input
              name="taxId"
              required
              className={`${field} uppercase`}
              placeholder="On their bill, like 29ABCDE1234F1Z5"
              autoComplete="off"
            />
          </label>
        </div>
        <label className={label}>
          <span>
            Supplier&apos;s email{" "}
            <span className="font-normal text-muted">
              (optional: Cashfree&apos;s settlement emails go to yours if left
              out)
            </span>
          </span>
          <input
            name="email"
            type="email"
            className={field}
            placeholder="accounts@sharmatraders.in"
            autoComplete="off"
          />
        </label>

        <fieldset className="flex flex-col gap-1.5 text-sm">
          <legend className="mb-1.5 font-medium">Pay by</legend>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                {
                  value: "upi",
                  text: "UPI ID",
                  icon: <Smartphone className="size-4" />,
                },
                {
                  value: "bank",
                  text: "Bank account",
                  icon: <Landmark className="size-4" />,
                },
              ] as const
            ).map((m) => (
              <label
                key={m.value}
                className={cn(
                  "flex cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 py-3 transition-colors has-focus-visible:ring-4 has-focus-visible:ring-accent/15",
                  "relative",
                  method === m.value
                    ? "border-accent text-accent"
                    : "border-line bg-surface hover:border-accent/40",
                )}
              >
                {method === m.value && (
                  <motion.span
                    layoutId="pay-by"
                    className="absolute inset-0 -z-0 rounded-[11px] bg-accent-soft/70"
                    transition={{ type: "spring", stiffness: 500, damping: 38 }}
                  />
                )}
                <input
                  type="radio"
                  name="method"
                  value={m.value}
                  checked={method === m.value}
                  onChange={() => setMethod(m.value)}
                  className="sr-only"
                />
                <span className="relative flex items-center gap-2.5">
                  {m.icon} <span className="font-medium">{m.text}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {method === "upi" ? (
          <label className={label}>
            UPI ID
            <input
              name="vpa"
              required
              className={field}
              placeholder="sharmatraders@okhdfc"
              autoComplete="off"
            />
          </label>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={label}>
              Account number
              <input
                name="account"
                required
                inputMode="numeric"
                className={field}
                autoComplete="off"
              />
            </label>
            <label className={label}>
              IFSC
              <input
                name="ifsc"
                required
                className={`${field} uppercase`}
                placeholder="HDFC0001234"
                autoComplete="off"
              />
            </label>
          </div>
        )}

        <label className="flex items-start gap-3 rounded-xl bg-warn-soft/70 p-3.5 text-sm">
          <input
            type="checkbox"
            name="confirmed"
            className="mt-0.5 size-4 accent-[var(--accent)]"
          />
          <span>
            <span className="flex items-center gap-1.5 font-medium">
              <ShieldCheck className="size-4 text-warn" /> I confirmed these
              details with the supplier myself
            </span>
            <span className="text-muted">
              By phone or in person. Money sent to a wrong account is hard to
              get back.
            </span>
          </span>
        </label>

        {state.error && <Alert>{state.error}</Alert>}
        {state.saved && <Alert tone="success">{state.saved}</Alert>}

        <button
          type="submit"
          disabled={pending}
          className={button({ className: "self-start" })}
        >
          {pending ? "Adding to Cashfree…" : "Save account"}
        </button>
      </form>
    </Card>
  );
}
