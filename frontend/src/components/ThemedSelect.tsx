import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";

type ThemedSelectProps = {
  id: string;
  value: string;
  placeholder: string;
  options: { value: string; label: string }[];
  ariaLabel: string;
  disabled?: boolean;
  invalid?: boolean;
  onChange: (value: string) => void;
};

export default function ThemedSelect({
  id,
  value,
  placeholder,
  options,
  ariaLabel,
  disabled = false,
  invalid = false,
  onChange,
}: ThemedSelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const selected = options.find((option) => option.value === value);

  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    (list?.querySelector<HTMLElement>('[aria-selected="true"]') ?? list?.querySelector<HTMLElement>('[role="option"]'))?.focus();
  }, [open]);

  function closeAndRefocus() {
    triggerRef.current?.focus();
    setOpen(false);
  }

  function moveFocus(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape" || event.key === "Tab") {
      closeAndRefocus();
      return;
    }
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="option"]')];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next = { ArrowDown: Math.min(index + 1, items.length - 1), ArrowUp: Math.max(index - 1, 0), Home: 0, End: items.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    items[next]?.focus();
  }

  return (
    <div ref={rootRef} className={`relative ${open ? "z-[120]" : "z-0"}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={invalid}
        onClick={() => setOpen((current) => !current)}
        className={`flex w-full min-w-0 cursor-pointer items-center justify-between gap-3 rounded-xl border bg-surface px-4 py-3 text-left text-sm font-semibold shadow-sm transition hover:border-accent/60 focus:outline-none focus:ring-4 focus:ring-accent/10 disabled:cursor-not-allowed disabled:opacity-60 ${invalid ? "border-danger" : "border-border"}`}
      >
        <span className={`min-w-0 truncate ${selected ? "text-text" : "text-muted"}`}>
          {selected?.label ?? placeholder}
        </span>
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={`size-4 shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`}>
          <path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && !disabled && (
        <div
          ref={listRef}
          role="listbox"
          onKeyDown={moveFocus}
          aria-label={ariaLabel}
          className="themed-scrollbar absolute left-0 top-full z-[130] mt-1.5 max-h-72 w-full min-w-44 overflow-y-auto rounded-2xl border border-border bg-surface p-2 shadow-2xl shadow-black/30"
        >
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={value === option.value}
              onClick={() => {
                onChange(option.value);
                closeAndRefocus();
              }}
              className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition ${value === option.value ? "bg-accent font-semibold text-white" : "text-muted hover:bg-background hover:text-text"}`}
            >
              <span className="min-w-0 truncate">{option.label}</span>
              {value === option.value && <span aria-hidden="true" className="shrink-0">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
