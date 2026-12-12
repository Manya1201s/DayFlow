"use client";

import { AlertTriangle, Loader2, X } from "lucide-react";
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { BUTTON_VARIANTS, buttonClass, cx } from "./styles";

export { buttonClass, cx };

export function Button({ variant, small, busy, className, children, type = "button", ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof BUTTON_VARIANTS; small?: boolean; busy?: boolean }) {
  return (
    <button type={type} className={cx(buttonClass(variant, small), className)} {...props} disabled={busy || props.disabled}>
      {busy && <Loader2 size={14} className="animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function IconButton({ label, children, className, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label}
      className={cx("inline-grid size-9 shrink-0 place-items-center rounded-xl text-muted transition-colors hover:bg-accent-soft hover:text-accent-strong disabled:opacity-40", className)} {...props}>
      {children}
    </button>
  );
}

export function Field({ label, hint, children, className }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx("block", className)}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Card({ title, action, children, className }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx("card p-4 sm:p-5", className)}>
      {(title || action) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="min-w-0 text-base font-semibold">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

const TILE = {
  accent: "bg-accent-soft text-accent", success: "bg-success-soft text-success", warn: "bg-warn-soft text-warn",
  info: "bg-info-soft text-info", danger: "bg-danger-soft text-danger",
};
export type Tone = keyof typeof TILE;

/** The coloured rounded square behind an icon. Decorative: the text beside it carries the meaning. */
export function IconTile({ tone = "accent", large, children }: { tone?: Tone; large?: boolean; children: ReactNode }) {
  return <span aria-hidden className={cx("grid shrink-0 place-items-center rounded-2xl", large ? "size-12" : "size-10", TILE[tone])}>{children}</span>;
}

export function StatCard({ icon, tone, label, value, hint }: { icon: ReactNode; tone?: Tone; label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="card flex flex-col items-start gap-3 p-4 sm:flex-row sm:items-center">
      <IconTile tone={tone} large>{icon}</IconTile>
      <div className="min-w-0">
        <p className="text-xs font-medium text-muted">{label}</p>
        <p className="text-2xl font-bold leading-tight tabular-nums">{value}</p>
        {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
      </div>
    </div>
  );
}

export function PageHeader({ title, subtitle, icon, children }: { title: string; subtitle?: ReactNode; icon?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        {icon && <span className="hidden sm:block"><IconTile large>{icon}</IconTile></span>}
        <div className="min-w-0">
          <h1 className="text-2xl font-bold sm:text-3xl">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
        </div>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | Tone }) {
  const tones = { ...TILE, neutral: "bg-surface-2 text-muted", accent: "bg-accent-soft text-accent-strong" };
  return <span className={cx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium", tones[tone])}>{children}</span>;
}

export function Tabs<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, string][]; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex max-w-full gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1">
      {options.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}
          className={cx("min-h-8 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors", value === key ? "bg-accent text-on-accent" : "text-muted hover:bg-accent-soft hover:text-accent-strong")}>
          {text}
        </button>
      ))}
    </div>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
      className={cx("relative h-6 w-11 shrink-0 rounded-full transition-colors", checked ? "bg-accent" : "bg-line")}>
      <span className={cx("absolute top-0.5 size-5 rounded-full bg-white shadow transition-all", checked ? "left-[1.375rem]" : "left-0.5")} />
    </button>
  );
}

/** Native <dialog>: focus trapping, Escape and inert background come from the browser. */
export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  if (!open) return null;
  return (
    <dialog ref={ref} aria-labelledby={titleId} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}
      className="modal rounded-3xl border border-line bg-surface p-0 text-ink shadow-2xl">
      <div className="fade-in p-4 sm:p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
          <IconButton label="Close" onClick={onClose}><X size={18} /></IconButton>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function Confirm({ open, title, message, confirmLabel = "Delete", busy, onConfirm, onClose }:
  { open: boolean; title: string; message: string; confirmLabel?: string; busy?: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <p className="text-sm text-muted">{message}</p>
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="danger" busy={busy} onClick={onConfirm}>{confirmLabel}</Button>
      </div>
    </Modal>
  );
}

export function Skeleton({ rows = 3, className }: { rows?: number; className?: string }) {
  return (
    <div className={cx("space-y-3", className)} role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="h-14 animate-pulse rounded-2xl bg-accent-soft" />)}
    </div>
  );
}

export function EmptyState({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-4 py-10 text-center">
      {icon && <div aria-hidden className="mb-3 grid size-16 place-items-center rounded-full bg-accent-soft text-accent">{icon}</div>}
      <p className="font-semibold">{title}</p>
      {children && <div className="mt-1 max-w-sm text-sm text-muted">{children}</div>}
    </div>
  );
}

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div role="alert" className="card flex flex-wrap items-center gap-3 p-4 text-sm">
      <AlertTriangle size={18} className="text-danger" aria-hidden />
      <span className="flex-1">{error instanceof Error ? error.message : "Something went wrong"}</span>
      {retry && <Button small onClick={retry}>Retry</Button>}
    </div>
  );
}

export function Notice({ tone = "warn", children }: { tone?: "warn" | "accent" | "danger"; children: ReactNode }) {
  const tones = { warn: "bg-warn-soft text-warn", accent: "bg-accent-soft text-accent-strong", danger: "bg-danger-soft text-danger" };
  return <div role="status" className={cx("rounded-xl px-3 py-2.5 text-sm", tones[tone])}>{children}</div>;
}
