import { useState } from "react";
import { Link, useLocation } from "react-router";

type PetTip = {
  title: string;
  message: string;
  action: string;
  to: string;
};

function getPetTip(path: string): PetTip {
  if (path.startsWith("/transactions")) {
    return {
      title: "Your history, at a glance",
      message: "A quick note after each purchase or payday keeps your picture up to date.",
      action: "Add a transaction",
      to: "/transactions?new=1",
    };
  }

  if (path.startsWith("/profile")) {
    return {
      title: "Make this space yours",
      message: "Your profile photo and name help make CashFlow feel like your own.",
      action: "Open settings",
      to: "/settings",
    };
  }

  if (path.startsWith("/settings")) {
    return {
      title: "A little more your style",
      message: "Try another palette or switch the daily reminder on when it helps.",
      action: "See dashboard",
      to: "/dashboard",
    };
  }

  return {
    title: "Let’s check your flow",
    message: "Pick a time range, hover over the chart, and see where your money went.",
    action: "Add a transaction",
    to: "/transactions?new=1",
  };
}

export default function CashFlowPet() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const tip = getPetTip(pathname);

  return (
    <div className="cashflow-pet fixed bottom-5 right-5 z-40 sm:bottom-7 sm:right-7">
      {open && (
        <section
          className="pet-popover mb-3 w-[min(19rem,calc(100vw-2.5rem))] rounded-2xl border border-border bg-surface p-4 shadow-2xl"
          role="dialog"
          aria-modal="false"
          aria-labelledby="pet-title"
        >
          <div className="flex items-start gap-3">
            <PetCharacter className="pet-popover-character" />
            <div className="min-w-0 flex-1 pt-1">
              <div className="flex items-center gap-2">
                <h2 id="pet-title" className="text-sm font-bold text-text">Flow</h2>
                <span className="size-1.5 rounded-full bg-chart-3" aria-label="Here to help" />
              </div>
              <p className="mt-1 text-xs font-semibold text-accent">{tip.title}</p>
            </div>
            <button
              type="button"
              aria-label="Close Flow companion"
              onClick={() => setOpen(false)}
              className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted transition hover:bg-background hover:text-text"
            >
              ×
            </button>
          </div>
          <p className="mt-3 text-xs leading-5 text-muted">{tip.message}</p>
          <Link
            to={tip.to}
            onClick={() => setOpen(false)}
            className="pet-action mt-4 inline-flex items-center gap-2 rounded-xl border border-accent/25 bg-accent/10 px-3 py-2 text-xs font-bold text-accent transition hover:border-accent/50 hover:bg-accent/15"
          >
            {tip.action}
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-3.5"><path d="M4 10h11m-4-4 4 4-4 4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </Link>
        </section>
      )}

      <button
        type="button"
        aria-label={open ? "Close Flow companion" : "Open Flow companion"}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={`pet-trigger group/pet flex cursor-pointer items-center gap-2 rounded-full border border-border bg-surface/95 p-1.5 pr-3 text-left shadow-xl backdrop-blur-xl ${open ? "is-open" : ""}`}
      >
        <PetCharacter className="pet-trigger-character" />
        <span className="text-xs font-bold text-text">Flow</span>
        <span className="pet-trigger-dot size-1.5 rounded-full bg-chart-3" aria-hidden="true" />
      </button>
    </div>
  );
}

function PetCharacter({ className = "" }: { className?: string }) {
  return (
    <span className={`pet-character ${className}`} aria-hidden="true">
      <svg viewBox="0 0 64 64" fill="none" className="size-full">
        <path className="pet-body" d="M32 7c13.4 0 23 9.7 23 22.4v7.2C55 49.2 45.3 57 32 57S9 49.2 9 36.6v-7.2C9 16.7 18.6 7 32 7Z" />
        <path className="pet-fin" d="M24 9.2 19.5 4l8.8 2.4M40 9.2 44.5 4l-8.8 2.4" />
        <g className="pet-eyes"><ellipse cx="24.5" cy="29" rx="2.5" ry="3.2" className="pet-eye"/><ellipse cx="39.5" cy="29" rx="2.5" ry="3.2" className="pet-eye"/></g>
        <path className="pet-smile" d="M26 37c1.6 2.2 3.6 3.3 6 3.3s4.4-1.1 6-3.3" />
        <path className="pet-cheek" d="M16.8 35.5h3.4m23.6 0h3.4" />
        <path className="pet-curve" d="m23 48 5-4 4 2.8 8-9" />
        <circle className="pet-curve-dot" cx="40" cy="37.8" r="1.8" />
      </svg>
    </span>
  );
}
