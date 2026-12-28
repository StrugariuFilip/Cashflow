import { Children, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { canAnimate, MOTION_MS } from "../lib/motion";

const COUNT_MS = 550;
const wholeNumber = (value: number) => Math.round(value).toLocaleString("en-US");

export function CountUp({ value, format = wholeNumber }: { value: number; format?: (value: number) => string }) {
  const [shown, setShown] = useState(0);
  const current = useRef(0);

  useEffect(() => {
    const from = current.current;
    if (from === value) return;
    if (!canAnimate()) {
      current.current = value;
      setShown(value);
      return;
    }
    const start = performance.now();
    let frame = requestAnimationFrame(function step() {
      const progress = Math.min(1, (performance.now() - start) / COUNT_MS);
      current.current = progress === 1 ? value : from + (value - from) * (1 - (1 - progress) ** 3);
      setShown(current.current);
      if (progress < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);

  if (shown === value || !canAnimate()) return <>{format(value)}</>;
  // The transparent final value keeps the width steady and is what screen readers get.
  return (
    <span className="inline-grid *:[grid-area:1/1]">
      <span className="opacity-0">{format(value)}</span>
      <span aria-hidden="true">{format(shown)}</span>
    </span>
  );
}

/** First child of a `.tab-group`: the background that moves to the pressed button. */
export function TabIndicator({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);

  function place() {
    const indicator = ref.current;
    const active = indicator?.parentElement?.querySelector<HTMLElement>(':scope > [aria-pressed="true"]');
    if (!indicator) return;
    if (active) {
      indicator.style.transform = `translate(${active.offsetLeft}px, ${active.offsetTop}px)`;
      indicator.style.width = `${active.offsetWidth}px`;
      indicator.style.height = `${active.offsetHeight}px`;
    }
    // Shown only once placed, so it never slides in from the corner.
    indicator.hidden = !active;
  }

  useLayoutEffect(place);

  useEffect(() => {
    const group = ref.current?.parentElement;
    if (!group || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(place);
    for (const element of [group, ...group.children]) if (element !== ref.current) observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return <span ref={ref} hidden aria-hidden="true" className={`tab-indicator ${className}`} />;
}

/** Content enters from the side of the first `order` value that changed: right when it grew, left when it shrank. */
export function SlideIn({ order, className, children }: { order: number[]; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const previous = useRef(order);
  const animation = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    const direction = order.map((value, index) => Math.sign(value - previous.current[index])).find(Boolean);
    previous.current = order;
    const element = ref.current;
    if (!direction || !element || !canAnimate()) return;
    const running = animation.current?.playState === "running";
    const { transform, opacity } = getComputedStyle(element);
    const start = running ? { transform, opacity } : { transform: `translateX(${direction * 12}px)`, opacity: 0 };
    animation.current?.cancel();
    animation.current = element.animate([start, { transform: "none", opacity: 1 }], { duration: MOTION_MS, easing: "ease-out" });
  });

  return <div ref={ref} className={className}>{children}</div>;
}

/** Shows the first rows, or all of them, and changes height smoothly in between. */
export function ExpandingList({ open, limit = 3, className, children }: { open: boolean; limit?: number; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLUListElement>(null);
  const animation = useRef<Animation | null>(null);
  const wasOpen = useRef(open);
  const [full, setFull] = useState(open);
  if (open && !full) setFull(true);
  const rows = Children.toArray(children);

  useLayoutEffect(() => {
    const list = ref.current;
    if (!list || wasOpen.current === open) return;
    wasOpen.current = open;
    const lastPreviewRow = list.children[limit - 1];
    if (!lastPreviewRow || !canAnimate()) {
      setFull(open);
      return;
    }
    const running = animation.current?.playState === "running";
    const visibleHeight = list.getBoundingClientRect().height;
    animation.current?.cancel();
    const box = list.getBoundingClientRect();
    const preview = lastPreviewRow.getBoundingClientRect().bottom - box.top - parseFloat(getComputedStyle(lastPreviewRow).borderBottomWidth);
    const from = running ? visibleHeight : open ? preview : box.height;
    list.style.overflowY = "clip";
    const next = list.animate({ height: [`${from}px`, `${open ? box.height : preview}px`] }, { duration: MOTION_MS, easing: "ease-out", fill: "forwards" });
    animation.current = next;
    next.onfinish = () => {
      if (open) {
        next.cancel();
        list.style.overflowY = "";
      } else setFull(false);
    };
  }, [open, limit]);

  useLayoutEffect(() => {
    if (full) return;
    animation.current?.cancel();
    if (ref.current) ref.current.style.overflowY = "";
  }, [full]);

  return <ul ref={ref} className={className}>{full ? rows : rows.slice(0, limit)}</ul>;
}

export function IconSwap({ swapped, from, to }: { swapped: boolean; from: ReactNode; to: ReactNode }) {
  return (
    <span aria-hidden="true" className="icon-swap">
      <span data-shown={!swapped}>{from}</span>
      <span data-shown={swapped}>{to}</span>
    </span>
  );
}
