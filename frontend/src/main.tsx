import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { Toaster } from "sonner";
import App from "./App";
import "@fontsource/fraunces/600.css";
import "./index.css";
import StartupSplash from "./components/StartupSplash";
import { applyMode, applyTheme, getSavedMode, getSavedTheme } from "./lib/preferences";
import { applyEquippedRewardTheme } from "./lib/rewards";

function StartupGate() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timeout = window.setTimeout(() => setReady(true), reducedMotion ? 180 : 1450);
    return () => window.clearTimeout(timeout);
  }, []);

  if (!ready) return <StartupSplash />;

  return (
    <>
      <App />
      <Toaster position="top-right" richColors />
    </>
  );
}

// Before the first render, so the startup animation already uses the saved theme.
applyTheme(getSavedTheme());
applyMode(getSavedMode());
applyEquippedRewardTheme();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <StartupGate />
    </BrowserRouter>
  </StrictMode>,
);
