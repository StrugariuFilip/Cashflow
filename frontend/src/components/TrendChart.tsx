import { useState, type KeyboardEvent, type PointerEvent } from "react";

type TrendChartProps = {
  /** Horizontal position of each point, from 0 to 1. */
  xs: number[];
  /** Number of equal periods across the width. Points more than one period apart are not connected. */
  slots: number;
  lines: { color: string; dashed?: boolean; values: number[] }[];
  labels: { x: number; text: string }[];
  ariaLabel: string;
  emptyMessage: string;
  describe: (index: number) => { title: string; value: string; note?: string };
  /** Fits the vertical scale to the lowest and highest value, and shows both. Without it the scale includes zero. */
  axisFormat?: (value: number) => string;
  /** Period to emphasize. */
  highlight?: number;
  /** Makes each period selectable. Needs one label per period. */
  onSelect?: (slot: number) => void;
};

export default function TrendChart({ xs, slots, lines, labels, ariaLabel, emptyMessage, describe, axisFormat, highlight, onSelect }: TrendChartProps) {
  const [active, setActive] = useState<number | null>(null);
  const values = lines.flatMap((line) => line.values);
  const min = Math.min(...values, ...(axisFormat ? [] : [0]));
  const max = Math.max(...values, ...(axisFormat ? [] : [0]));
  // A flat balance has no range, so it is drawn in the middle.
  const top = (value: number) => max === min ? (axisFormat ? 50 : 100) : (max - value) / (max - min) * 100;
  const highlighted = xs.findIndex((x) => Math.floor(x * slots) === highlight);
  const isConnected = (index: number) => index > 0 && index < xs.length && xs[index] - xs[index - 1] < 1.01 / slots;
  // A point without neighbors has no line, so it always shows its marker.
  const marked = xs.map((_, index) => index).filter((index) => index === (active ?? highlighted) || (!isConnected(index) && !isConnected(index + 1)));

  function followPointer(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    const nearest = xs.reduce((best, value, index) => Math.abs(value - x) < Math.abs(xs[best] - x) ? index : best, 0);
    setActive(Math.abs(xs[nearest] - x) < 0.51 / slots ? nearest : null);
  }

  function moveWithKeys(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    setActive((current) => Math.max(0, Math.min(xs.length - 1, (current ?? xs.length - 1) + step)));
  }

  if (xs.length === 0) return <p className="flex h-64 items-center justify-center text-sm">{emptyMessage}</p>;

  const point = describe(active ?? xs.length - 1);
  return (
    <div className="flex gap-3">
      {axisFormat && <div aria-hidden="true" className="relative mt-14 h-36 shrink-0 text-xs tabular-nums sm:text-sm">
        {(max === min ? [max] : [max, min]).map((value) => <span key={value} className="block -translate-y-1/2" style={{ position: value === max ? "relative" : "absolute", top: `${top(value)}%`, right: 0 }}>{axisFormat(value)}</span>)}
        {max !== min && <span className="invisible block h-0">{axisFormat(min)}</span>}
      </div>}
      <div className="min-w-0 flex-1">
      <div
        role="slider"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-valuemin={0}
        aria-valuemax={xs.length - 1}
        aria-valuenow={active ?? xs.length - 1}
        aria-valuetext={`${point.title}: ${point.value}${point.note ? `, ${point.note}` : ""}`}
        onPointerMove={followPointer}
        onPointerDown={followPointer}
        onClick={onSelect && ((event) => {
          const box = event.currentTarget.getBoundingClientRect();
          onSelect(Math.max(0, Math.min(slots - 1, Math.floor((event.clientX - box.left) / box.width * slots))));
        })}
        onPointerLeave={() => setActive(null)}
        onFocus={() => setActive((current) => current ?? xs.length - 1)}
        onBlur={() => setActive(null)}
        onKeyDown={moveWithKeys}
        className={`relative touch-pan-y rounded-lg pt-14 ${onSelect ? "cursor-pointer" : "cursor-crosshair"}`}
      >
        <div className="relative h-36">
          {highlight !== undefined && <span aria-hidden="true" className="absolute inset-y-0 rounded-lg bg-current opacity-10" style={{ left: `${highlight / slots * 100}%`, width: `${100 / slots}%` }} />}
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 size-full overflow-visible" fill="none">
            {[0, 1, 2, 3].map((line) => <line key={line} x1="0" x2="100" y1={line * 100 / 3} y2={line * 100 / 3} stroke="currentColor" strokeOpacity=".18" vectorEffect="non-scaling-stroke" />)}
            {min < 0 && max >= 0 && <line x1="0" x2="100" y1={top(0)} y2={top(0)} stroke="currentColor" strokeOpacity=".5" vectorEffect="non-scaling-stroke" />}
            {lines.map((line) => <path key={line.color} d={line.values.map((value, index) => `${isConnected(index) ? "L" : "M"}${(xs[index] * 100).toFixed(3)},${top(value).toFixed(3)}`).join("")} stroke={line.color} strokeWidth="3" strokeDasharray={line.dashed ? "8 6" : undefined} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
          </svg>
          {marked.flatMap((index) => lines.map((line) => <span key={`${index}-${line.color}`} aria-hidden="true" className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: `${xs[index] * 100}%`, top: `${top(line.values[index])}%`, backgroundColor: line.color }} />))}
        </div>
        {active !== null && <>
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-px bg-current opacity-25" style={{ left: `${xs[active] * 100}%` }} />
          {/* Shifting by its own position keeps the tooltip inside the chart at both edges. */}
          <span aria-hidden="true" className="pointer-events-none absolute top-1 whitespace-nowrap rounded-xl border border-border bg-surface px-3 py-1.5 text-sm text-text shadow-sm" style={{ left: `${xs[active] * 100}%`, transform: `translateX(-${xs[active] * 100}%)` }}>{point.title} · <strong className="font-semibold tabular-nums">{point.value}</strong>{point.note && ` · ${point.note}`}</span>
        </>}
      </div>
      <div aria-hidden={!onSelect} className="relative mt-1 h-9 text-xs sm:text-sm">
        {labels.map((label, index) => {
          const style = { left: `${label.x * 100}%` };
          return onSelect
            ? <button key={label.x} type="button" aria-pressed={index === highlight} onClick={() => onSelect(index)} className={`absolute -translate-x-1/2 cursor-pointer rounded-lg px-1.5 py-2 hover:underline sm:px-3 ${index === highlight ? "font-bold" : ""}`} style={style}>{label.text}</button>
            : <span key={label.x} className="absolute -translate-x-1/2 py-2" style={style}>{label.text}</span>;
        })}
      </div>
      </div>
    </div>
  );
}
