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
      className={`cashflow-mark inline-flex shrink-0 items-center justify-center rounded-[30%] ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 48 48" fill="none" className="size-[76%]">
        <path
          className="cashflow-mark-ring"
          d="M35.1 15.8A15.2 15.2 0 1 0 35.6 30.8"
          stroke="var(--color-primary)"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <path
          className="cashflow-mark-chart"
          d="M12.3 28.4 19.7 21l5.2 4.1 10.4-11.6m-6.6 0h6.8v6.8"
          stroke="var(--color-accent)"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle className="cashflow-mark-node" cx="35.3" cy="13.5" r="2.2" fill="var(--color-text)" />
      </svg>
    </span>
  );
}
