import type { ReactNode } from "react";

export function buttonClass(kind: "leaf" | "ink" | "clay" | "ghost" = "leaf") {
  const base =
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-center text-base font-semibold transition-colors duration-150 hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-leaf disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:opacity-50";
  if (kind === "ink") return `${base} bg-ink text-paper`;
  if (kind === "clay") return `${base} bg-clay text-paper`;
  if (kind === "ghost") return `${base} border border-line bg-card text-ink`;
  return `${base} bg-leaf text-paper`;
}

export const fieldClass =
  "w-full rounded-xl border border-line bg-card px-3 py-3 text-base font-normal text-ink transition-colors focus:border-leaf focus:outline-2 focus:outline-offset-1 focus:outline-leaf disabled:cursor-not-allowed disabled:bg-paper disabled:opacity-60";

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
      {label}
      {children}
      {hint ? <span className="text-sm font-normal text-ink/80">{hint}</span> : null}
    </label>
  );
}

export function Panel({ children, className = "", id }: { children: ReactNode; className?: string; id?: string }) {
  return <section id={id} className={`rounded-xl border border-line bg-card p-4 sm:p-5 ${className}`}>{children}</section>;
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        {eyebrow ? <p className="text-sm font-semibold text-leaf">{eyebrow}</p> : null}
        <h1 className="font-display text-4xl leading-tight">{title}</h1>
        {description ? <p className="mt-2 max-w-2xl text-ink/80">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </header>
  );
}

export function LoadingState({ label = "Loading…", className = "" }: { label?: string; className?: string }) {
  return (
    <div role="status" aria-live="polite" className={`rounded-xl bg-paper p-4 text-sm font-semibold text-ink/80 ${className}`}>
      <span className="mr-2 inline-block size-3 animate-pulse rounded-full bg-leaf align-middle" aria-hidden="true" />
      {label}
    </div>
  );
}

export function EmptyState({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-line bg-card p-4 text-sm text-ink/80 ${className}`}>{children}</div>;
}

export function ErrorState({ children, action, className = "" }: { children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div role="alert" className={`rounded-xl border border-clay bg-card p-4 text-sm text-clay ${className}`}>
      <p>{children}</p>
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}
