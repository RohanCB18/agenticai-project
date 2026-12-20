"use client";

// "Receipt Checkout" by whosmariiia, from 21st.dev (https://21st.dev/r/whosmariiia/receipt-checkout).
// Adapted for Munshi's counter: the paper that feeds out of a printer slot, its torn edge, dotted
// rules and ink stamp. Its pay button and replay control are left out (the till has taken the
// payment by now); amounts come from the bill, and the same paper can go to a real printer.

import "./receipt.css";
import { rupees } from "@/lib/counter-bill";
import { cn } from "@/lib/utils";

export type ReceiptItem = { id: string; name: string; unit: string; quantity: number; pricePaise: number; amountPaise: number };

export interface ReceiptProps {
  storeName: string;
  billNumber: string;
  /** When the bill was settled, already formatted. */
  at: string;
  items: ReceiptItem[];
  totalPaise: number;
  /** "UDHAAR" when nothing was paid yet: the stamp must never say more than what happened. */
  stamp: "PAID" | "UDHAAR";
  /** How it was settled, e.g. "Paid by UPI". */
  how: string;
  className?: string;
}

export function Receipt({ storeName, billNumber, at, items, totalPaise, stamp, how, className }: ReceiptProps) {
  return (
    <section className={cn("rcpt", className)} aria-label={`Receipt from ${storeName}`}>
      <div className="rcpt-printer" aria-hidden>
        <div className="rcpt-slot" />
        <span className="rcpt-light" />
      </div>
      <div className="rcpt-feed">
        <article className="rcpt-paper">
          <h2 className="rcpt-store">{storeName}</h2>
          <div className="rcpt-meta">
            <span>BILL {billNumber}</span>
            <span>{at}</span>
          </div>
          <ul className="rcpt-items">
            {items.map((item) => (
              <li key={item.id}>
                <div className="rcpt-product">
                  <span>{item.name}</span>
                  <small>
                    {item.quantity} {item.unit} × {rupees(item.pricePaise)}
                  </small>
                </div>
                <span className="rcpt-amount">{rupees(item.amountPaise)}</span>
              </li>
            ))}
          </ul>
          <div className="rcpt-total">
            <span>Total</span>
            <span>{rupees(totalPaise)}</span>
          </div>
          <strong className={cn("rcpt-stamp", stamp === "UDHAAR" && "rcpt-stamp-due")}>{stamp}</strong>
          <p className="rcpt-note">{how}</p>
          <p className="rcpt-note">Thank you, come again!</p>
        </article>
      </div>
    </section>
  );
}
