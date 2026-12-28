import type { ReactNode } from "react";

import CashFlowMark from "./CashFlowMark";
import CashFlowName from "./CashFlowName";

const goals = [
  { name: "Emergency fund", saved: 2100, target: 3000, style: "goal-slot-left" },
  { name: "New laptop", saved: 1850, target: 4000, style: "goal-slot-middle" },
  { name: "Summer trip", saved: 1240, target: 2000, style: "goal-slot-right" },
];

export default function AuthLayout({ children, leaving = false }: { children: ReactNode; leaving?: boolean }) {
  return (
    <main className="auth-page flex min-h-dvh bg-background p-6 text-text">
      <div className={`auth-card m-auto grid w-full max-w-[520px] min-[1100px]:min-h-[min(780px,calc(100dvh-3rem))] min-[1100px]:max-w-[1520px] min-[1100px]:grid-cols-[minmax(0,65fr)_minmax(444px,35fr)] ${leaving ? "is-leaving" : ""}`}>
        <aside className="hidden min-w-0 flex-col p-12 min-[1100px]:flex">
          <Logo />
          <p className="page-title mt-5 text-[56px] leading-[1.1] tracking-tight">
            Every goal,
            <br />
            <span className="text-(--brand-flow)">one step closer.</span>
          </p>
          <GoalCards />
        </aside>

        <section className="flex min-w-0 flex-col px-5 py-8 sm:px-8 sm:py-12">
          <div className="mx-auto flex w-full max-w-[380px] flex-1 flex-col">
            <div className="mb-10 min-[1100px]:hidden"><Logo /></div>
            <div className="my-auto">{children}</div>
          </div>
        </section>
      </div>
    </main>
  );
}

export function LockIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="pointer-events-none absolute left-4 top-1/2 size-[18px] -translate-y-1/2 text-muted">
      <rect x="4.5" y="10" width="15" height="10" rx="2.5" />
      <path d="M8 10V7.5a4 4 0 0 1 8 0V10" strokeLinecap="round" />
      <circle cx="12" cy="15" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function Logo() {
  return (
    <div className="flex items-center gap-3 text-2xl">
      <CashFlowMark size={36} />
      <CashFlowName />
    </div>
  );
}

function GoalCards() {
  return (
    <div aria-hidden="true" className="goal-fan -mx-12 mt-6 -mb-6 grid min-h-[260px] flex-1 place-items-center">
      {goals.map((goal) => (
        <div key={goal.name} className={`goal-slot ${goal.style}`}>
          <div className="goal-float">
            <div className="goal-card flex flex-col justify-between">
              <div className="flex items-start justify-between">
                <span className="font-semibold">{goal.name}</span>
                <CashFlowMark size={28} />
              </div>
              <div>
                <p className="page-title goal-card-amount tabular-nums">{goal.saved.toLocaleString("en-US")}</p>
                <p className="goal-card-note">saved of {goal.target.toLocaleString("en-US")}</p>
                <div className="goal-card-track">
                  <div style={{ width: `${(goal.saved / goal.target) * 100}%` }} />
                </div>
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
