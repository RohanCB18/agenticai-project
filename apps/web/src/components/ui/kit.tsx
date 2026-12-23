import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

// Munshi's small design kit: buttons, cards, headers, stats and badges shared by every page.

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

const VARIANTS: Record<Variant, string> = {
  primary:
    "bg-accent text-on-accent shadow-glow hover:bg-[color-mix(in_oklab,var(--accent)_86%,black)]",
  secondary:
    "border border-line bg-surface text-ink shadow-card hover:border-accent/60 hover:text-accent",
  ghost: "text-muted hover:bg-accent-soft/60 hover:text-ink",
  danger: "bg-danger text-white hover:brightness-110",
};

const SIZES: Record<Size, string> = {
  sm: "h-8 gap-1.5 rounded-lg px-3 text-sm",
  md: "h-10 gap-2 rounded-xl px-4 text-sm",
  lg: "h-12 gap-2 rounded-2xl px-6 text-base",
};

/** Class names for a button or a link styled as one. */
export function button({
  variant = "primary",
  size = "md",
  className,
}: { variant?: Variant; size?: Size; className?: string } = {}) {
  return cn(
    "inline-flex shrink-0 items-center justify-center font-medium whitespace-nowrap transition-[transform,filter,background-color,border-color,color] duration-150 outline-none select-none",
    "focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-paper active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50",
    VARIANTS[variant],
    SIZES[size],
    className,
  );
}

export const field =
  "w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 text-ink shadow-card outline-none transition-[border-color,box-shadow] placeholder:text-muted/60 focus-visible:border-accent focus-visible:ring-4 focus-visible:ring-accent/15";

export function Card({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "rounded-2xl bg-surface",
        className,
      )}
      {...props}
    />
  );
}

/** `icon` is accepted and left out: the heading says what the section is. */
export function CardHeader({ title, description, action }: { title: ReactNode; description?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 px-5 pt-3.5 pb-3">
      <div className="min-w-0">
        <h2 className="font-display text-lg leading-tight font-semibold">{title}</h2>
        {description && <p className="mt-0.5 text-[15px] leading-snug text-muted">{description}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="font-display text-2xl leading-tight font-semibold">
          {eyebrow} <span className="font-normal text-muted">{title}</span>
        </h1>
        {description && <p className="mt-0.5 max-w-[75ch] text-[15px] leading-snug text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

type Tone = "accent" | "success" | "warn" | "danger" | "neutral";

const TONES: Record<Tone, { badge: string; icon: string; glow: string }> = {
  accent: {
    badge: "bg-accent-soft text-accent",
    icon: "bg-accent-soft text-accent",
    glow: "from-accent/15",
  },
  success: {
    badge: "bg-success-soft text-success",
    icon: "bg-success-soft text-success",
    glow: "from-success/15",
  },
  warn: {
    badge: "bg-warn-soft text-warn",
    icon: "bg-warn-soft text-warn",
    glow: "from-warn/15",
  },
  danger: {
    badge: "bg-danger-soft text-danger",
    icon: "bg-danger-soft text-danger",
    glow: "from-danger/15",
  },
  neutral: {
    badge: "bg-paper text-muted ring-1 ring-line ring-inset",
    icon: "bg-paper text-muted",
    glow: "from-line/40",
  },
};

export function Badge({
  tone = "neutral",
  dot,
  className,
  children,
}: {
  tone?: Tone;
  dot?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        TONES[tone].badge,
        className,
      )}
    >
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

/** Nothing here yet: a blank khata page whose lines are ruled once, and what to do to fill it. After "Empty State" on 21st.dev. */
export function EmptyState({ icon, title, children }: { icon?: ReactNode; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex max-w-md items-center gap-4 py-2">
      <span aria-hidden className="relative h-16 w-13 shrink-0">
        <svg viewBox="0 0 52 64" fill="none" className="size-full">
          <rect x="0.75" y="0.75" width="50.5" height="62.5" rx="5" className="fill-raised stroke-line" strokeWidth="1.5" />
          <path d="M12 1v62" className="stroke-bahi/50" strokeWidth="1.5" />
          {[14, 24, 34, 44, 54].map((y, i) => (
            <path key={y} d={`M17 ${y}h29`} pathLength={1} className="animate-rule stroke-accent/25 motion-reduce:animate-none" strokeWidth="1.5" strokeDasharray="1" style={{ animationDelay: `${i * 90}ms` }} />
          ))}
        </svg>
        {icon && <span className="absolute -right-2 -bottom-1.5 grid size-7 place-items-center rounded-lg bg-marigold text-bahi-deep [&_svg]:size-4">{icon}</span>}
      </span>
      <div>
        <p className="font-medium">{title}</p>
        {children && <p className="mt-0.5 text-[15px] leading-snug text-muted">{children}</p>}
      </div>
    </div>
  );
}

export function Alert({
  tone = "danger",
  children,
  className,
}: {
  tone?: "danger" | "success" | "neutral";
  children: ReactNode;
  className?: string;
}) {
  const tones = {
    danger: "bg-danger-soft text-danger",
    success: "bg-success-soft text-success",
    neutral: "border border-line text-muted",
  };
  return (
    <p
      role={tone === "danger" ? "alert" : "status"}
      className={cn("rounded-xl px-3.5 py-2.5 text-sm", tones[tone], className)}
    >
      {children}
    </p>
  );
}

/** The loading line shown while a page's data streams in. */
export function Loading({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-6" aria-busy>
      <div className="flex flex-col gap-2">
        <div className="h-3 w-24 animate-pulse rounded-full bg-line" />
        <div className="h-9 w-64 animate-pulse rounded-xl bg-line" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="h-36 animate-pulse rounded-2xl bg-line/60" />
        <div className="h-36 animate-pulse rounded-2xl bg-line/60" />
      </div>
      <p className="text-sm text-muted">{children}</p>
    </div>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("grid size-9 place-items-center rounded-lg bg-marigold text-xl leading-none font-bold text-bahi-deep", className)}>
      म
    </span>
  );
}
