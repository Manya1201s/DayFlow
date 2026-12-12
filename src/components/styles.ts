// Class helpers usable from both Server and Client Components.
export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

export const BUTTON_VARIANTS = {
  primary: "bg-accent text-on-accent shadow-sm hover:bg-accent-strong",
  secondary: "border border-line bg-surface text-ink hover:border-accent/40 hover:bg-accent-soft",
  ghost: "text-muted hover:bg-surface-2 hover:text-ink",
  danger: "bg-danger-soft text-danger hover:brightness-95",
};

export function buttonClass(variant: keyof typeof BUTTON_VARIANTS = "secondary", small = false) {
  return cx(
    "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl font-semibold transition-colors disabled:opacity-50 disabled:pointer-events-none",
    small ? "min-h-8 px-2.5 text-xs" : "min-h-10 px-3.5 text-sm",
    BUTTON_VARIANTS[variant],
  );
}
