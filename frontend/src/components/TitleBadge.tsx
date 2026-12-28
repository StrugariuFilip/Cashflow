import { getRewardTitleName, LEVEL_TEN_TITLE_ID } from "../lib/rewards";

export default function TitleBadge({ titleId, large = false }: { titleId?: string | null; large?: boolean }) {
  const name = getRewardTitleName(titleId);
  if (!name) return null;
  if (titleId === LEVEL_TEN_TITLE_ID) {
    return (
      <span className={`legend-title-badge shrink-0 ${large ? "px-3.5! py-1.5! text-[13px]!" : ""}`} title="Level 10 exclusive title">
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className={`relative z-[1] ${large ? "size-[13px]" : "size-3"}`}><path d="M10 1.6l2.2 5.1 5.5.5-4.2 3.6 1.3 5.4L10 13.4l-4.8 2.8 1.3-5.4L2.3 7.2l5.5-.5L10 1.6Z"/></svg>
        <span className="legend-title-text relative z-[1]">{name}</span>
      </span>
    );
  }
  return <span className={`inline-flex shrink-0 rounded-full border border-accent/25 bg-accent/10 leading-4 font-semibold text-accent ${large ? "px-3.5 py-1.5 text-[13px]" : "px-2 py-0.5 text-[10px]"}`}>{name}</span>;
}
