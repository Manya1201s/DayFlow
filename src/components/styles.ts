// Class helpers usable from both Server and Client Components.
export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

export const BUTTON_VARIANTS = {
  primary: "bg-accent text-on-accent hover:bg-accent-strong",
  secondary: "border border-line bg-surface text-ink hover:bg-surface-2",
  ghost: "text-muted hover:bg-surface-2 hover:text-ink",
  danger: "bg-danger-soft text-danger hover:brightness-95",
};

export function buttonClass(variant: keyof typeof BUTTON_VARIANTS = "secondary", small = false) {
  return cx(
    "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none",
    small ? "min-h-8 px-2.5 text-xs" : "min-h-10 px-3.5 text-sm",
    BUTTON_VARIANTS[variant],
  );
}
