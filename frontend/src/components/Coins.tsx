import { CountUp } from "./Motion";

export function Coin({ size = 15 }: { size?: number }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" width={size} height={size} fill="none" stroke="var(--color-coin-ink)" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      <circle cx="8" cy="8" r="7.5" fill="var(--color-coin)" strokeWidth="1" />
      <circle cx="8" cy="8" r="5.8" strokeWidth="0.6" opacity="0.45" />
      <path d="M15 31l7-7 5 4 13-17M32 10h9v9" transform="translate(-0.4 1.85) scale(0.3)" strokeWidth="5.2" />
    </svg>
  );
}

export default function Coins({ value, size, className = "", counting = false }: { value: number; size?: number; className?: string; counting?: boolean }) {
  const amount = value.toLocaleString("en-US");
  return (
    <span role="img" aria-label={`${amount} coins`} className={`inline-flex items-center gap-1 tabular-nums ${className}`}>
      <Coin size={size} />{counting ? <CountUp value={value} /> : amount}
    </span>
  );
}
