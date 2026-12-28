import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

export const MOTION_MS = 220;

export function canAnimate() {
  return "animate" in Element.prototype && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Keeps a panel in the page until its closing transition ends. */
export function useExit(open: boolean) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);

  useEffect(() => {
    if (open) return;
    const timeout = window.setTimeout(() => setMounted(false), MOTION_MS);
    return () => window.clearTimeout(timeout);
  }, [open]);

  return open || (mounted && canAnimate());
}

function readRows(list: HTMLElement | null) {
  const listTop = list?.getBoundingClientRect().top ?? 0;
  return [...list?.querySelectorAll<HTMLElement>("[data-row]") ?? []].map((row) => ({
    row,
    key: row.dataset.row,
    top: row.getBoundingClientRect().top - listTop,
    opacity: Number(getComputedStyle(row).opacity),
  }));
}

/** Rows marked with data-row slide from where they were at `capture` when `order` changes. */
export function useRowSlide<T extends HTMLElement>(order: string) {
  const listRef = useRef<T>(null);
  const before = useRef<ReturnType<typeof readRows>>([]);
  const capture = useCallback(() => { before.current = readRows(listRef.current); }, []);

  useLayoutEffect(() => {
    if (!before.current.length || !canAnimate()) return;
    const old = new Map(before.current.map((item) => [item.key, item]));
    listRef.current?.querySelectorAll("[data-row]").forEach((row) => row.getAnimations().forEach((animation) => animation.cancel()));
    for (const { row, key, top } of readRows(listRef.current)) {
      const start = old.get(key);
      row.animate([
        { transform: `translateY(${start ? start.top - top : 0}px)`, opacity: start?.opacity ?? 0 },
        { transform: "none", opacity: 1 },
      ], { duration: 280, easing: "ease-out" });
    }
  }, [order]);

  return { listRef, capture };
}
