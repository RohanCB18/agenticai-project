import type { ComponentProps, ReactNode } from "react";
import { Tilt } from "@/components/ui/motion-plus";
import { cn } from "@/lib/utils";

// Munshi's small design kit: buttons, cards, headers, stats and badges shared by every page.

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md" | "lg";

const VARIANTS: Record<Variant, string> = {
  primary:
    "shine bg-accent text-on-accent shadow-glow hover:-translate-y-px hover:brightness-110 [background-image:linear-gradient(180deg,rgb(255_255_255/0.14),transparent)]",
  secondary:
    "border border-line bg-surface text-ink shadow-card hover:border-accent/50 hover:bg-accent-soft/40",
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
        "spotlight rounded-2xl border border-line bg-surface shadow-card transition-[box-shadow,transform] duration-300 hover:shadow-lift",
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({
  title,
  description,
  action,
  icon,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
      <div className="flex min-w-0 items-start gap-3">
        {icon && (
          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent [&_svg]:size-[18px]">
            {icon}
          </span>
        )}
        <div className="min-w-0">
          <h2 className="font-display text-lg leading-tight font-semibold">
            {title}
          </h2>
          {description && (
            <p className="mt-0.5 text-sm text-muted">{description}</p>
          )}
        </div>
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
    <header className="flex animate-rise flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <p className="text-xs font-semibold tracking-[0.14em] text-accent uppercase">
          {eyebrow}
        </p>
        <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
          {title}
        </h1>
        {description && (
          <p className="mt-2 max-w-2xl text-muted">{description}</p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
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
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        TONES[tone].badge,
        className,
      )}
    >
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = "accent",
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: Tone;
  className?: string;
}) {
  return (
    <Tilt className={cn("rounded-2xl", className)} max={5}>
      <Card className="group/stat relative h-full overflow-hidden p-5">
        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute -top-16 -right-16 size-44 animate-float rounded-full bg-gradient-to-br to-transparent blur-2xl",
            TONES[tone].glow,
          )}
        />
        <div className="relative flex items-start justify-between gap-3">
          <p className="text-sm font-medium text-muted">{label}</p>
          {icon && (
            <span
              className={cn(
                "grid size-9 place-items-center rounded-xl transition-transform duration-300 group-hover/stat:scale-110 group-hover/stat:-rotate-6 [&_svg]:size-[18px]",
                TONES[tone].icon,
              )}
            >
              {icon}
            </span>
          )}
        </div>
        <p className="relative mt-2 font-display text-4xl font-semibold tracking-tight tabular-nums">
          {value}
        </p>
        {hint && (
          <p className="relative mt-1 line-clamp-2 text-sm text-muted">
            {hint}
          </p>
        )}
      </Card>
    </Tilt>
  );
}

export function EmptyState({
  icon,
  title,
  children,
}: {
  icon?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line bg-surface/50 px-6 py-10 text-center">
      {icon && (
        <span className="mb-1 grid size-11 place-items-center rounded-2xl bg-accent-soft text-accent [&_svg]:size-5">
          {icon}
        </span>
      )}
      <p className="font-medium">{title}</p>
      {children && <p className="max-w-md text-sm text-muted">{children}</p>}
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
    <span
      className={cn(
        "grid size-8 place-items-center rounded-xl bg-accent text-on-accent shadow-glow [background-image:linear-gradient(135deg,var(--accent),var(--accent-2))]",
        className,
      )}
    >
      <svg
        viewBox="0 0 24 24"
        className="size-[18px]"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <path d="M4 19V6a2 2 0 0 1 2-2h12v15H6a2 2 0 0 0-2 2" />
        <path d="M8 8h6M8 12h4" />
      </svg>
    </span>
  );
}
