import { useEffect, useState } from "react";

import CashFlowMark from "./CashFlowMark";

export default function StartupSplash() {
  const [leaving, setLeaving] = useState(false);
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const exitTimer = window.setTimeout(() => setLeaving(true), reducedMotion ? 80 : 1150);
    const finishTimer = window.setTimeout(() => setFinished(true), reducedMotion ? 180 : 1450);
    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(finishTimer);
    };
  }, []);

  if (finished) return null;

  return (
    <div className={`startup-splash ${leaving ? "is-leaving" : ""}`} aria-label="CashFlow startup screen" role="img">
      <div className="startup-orbit startup-orbit-one" aria-hidden="true" />
      <div className="startup-orbit startup-orbit-two" aria-hidden="true" />
      <div className="startup-logo-lockup">
        <CashFlowMark className="startup-logo-mark" size={88} />
        <div className="startup-wordmark" aria-hidden="true">
          <span>Cash</span><span className="startup-wordmark-flow">Flow</span>
        </div>
      </div>
    </div>
  );
}
