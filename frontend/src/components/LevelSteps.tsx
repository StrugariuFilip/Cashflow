import { MAX_LEVEL } from "../lib/rewards";

export default function LevelSteps({ level, percent, animated = false }: { level: number; percent: number; animated?: boolean }) {
  return (
    <span className="accent-mark flex gap-1" aria-hidden="true">
      {Array.from({ length: MAX_LEVEL }, (_, index) => (
        <span key={index} className="h-2 flex-1 overflow-hidden rounded-sm bg-border">
          <span className={`block h-full bg-accent transition-[width] duration-500 ${animated && index + 1 === level ? "level-up-step" : ""}`} style={{ width: `${index < level ? 100 : index === level ? percent : 0}%` }} />
        </span>
      ))}
    </span>
  );
}
