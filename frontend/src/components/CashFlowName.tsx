export default function CashFlowName({ className = "" }: { className?: string }) {
  return <span translate="no" className={`cashflow-name ${className}`}>Cash<span className="cashflow-name-flow">Flow</span></span>;
}
