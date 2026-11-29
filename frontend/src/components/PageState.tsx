type PageStateKind = "loading" | "error" | "empty";

type PageStateProps = {
  kind: PageStateKind;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
  compact?: boolean;
};

const roleByKind: Record<PageStateKind, "status" | "alert"> = {
  loading: "status",
  error: "alert",
  empty: "status",
};

export default function PageState({
  kind,
  title,
  message,
  actionLabel,
  onAction,
  className = "",
  compact = false,
}: PageStateProps) {
  return (
    <section
      role={roleByKind[kind]}
      aria-live={kind === "error" ? "assertive" : "polite"}
      aria-busy={kind === "loading" ? true : undefined}
      className={`flex flex-col items-center justify-center rounded-2xl border border-border/70 bg-surface/80 text-center shadow-sm ${compact ? "px-4 py-5" : "min-h-36 px-5 py-8"} ${className}`}
    >
      <span
        aria-hidden="true"
        className={`mb-3 flex size-10 items-center justify-center rounded-xl border ${
          kind === "error"
            ? "border-danger/25 bg-danger/10 text-danger"
            : kind === "empty"
              ? "border-accent/20 bg-accent/10 text-accent"
              : "border-primary/20 bg-primary/10 text-primary"
        }`}
      >
        {kind === "loading" ? (
          <svg viewBox="0 0 24 24" fill="none" className="size-5 motion-safe:animate-spin">
            <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity=".22" strokeWidth="3" />
            <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          </svg>
        ) : kind === "error" ? (
          <svg viewBox="0 0 24 24" fill="none" className="size-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <path d="M12 8v5m0 3h.01" />
            <circle cx="12" cy="12" r="9" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" fill="none" className="size-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 7.5h14M7 12h10m-8 4.5h6" />
          </svg>
        )}
      </span>
      <h2 className="text-sm font-semibold text-text">{title}</h2>
      {message && <p className="mt-1.5 max-w-lg text-sm leading-6 text-muted">{message}</p>}
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 cursor-pointer rounded-xl border border-border px-4 py-2 text-sm font-semibold text-text transition hover:border-accent/50 hover:bg-accent/10 hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          {actionLabel}
        </button>
      )}
    </section>
  );
}
