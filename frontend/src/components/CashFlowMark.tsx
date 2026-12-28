type CashFlowMarkProps = {
  className?: string;
  size?: number;
};

export default function CashFlowMark({
  className = "",
  size = 40,
}: CashFlowMarkProps) {
  return (
    <span
      className={`cashflow-mark inline-flex shrink-0 items-center justify-center ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 48 48" fill="none" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" className="size-full">
        <path className="cashflow-mark-ring" pathLength="1" d="M25.5 7.1A17 17 0 1 0 40.7 27" />
        <path className="cashflow-mark-chart" pathLength="1" d="M15 31l7-7 5 4 13-17M32 10h9v9" />
      </svg>
    </span>
  );
}
