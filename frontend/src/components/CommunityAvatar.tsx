import { getProfileFrameAvatarClass, LEGEND_FRAME_ID, ORBIT_FRAME_ID } from "../lib/rewards";

export default function CommunityAvatar({ name, image, frameId = null, large = false, tiny = false, xl = false }: { name: string; image?: string | null; frameId?: string | null; large?: boolean; tiny?: boolean; xl?: boolean }) {
  const size = xl ? "size-20 text-2xl sm:size-28 sm:text-3xl" : tiny ? "size-7 text-[10px]" : large ? "size-14 text-lg" : "size-10 text-sm";
  const isLegend = frameId === LEGEND_FRAME_ID;
  const isOrbit = frameId === ORBIT_FRAME_ID;
  const initials = name.split(" ").filter(Boolean).map((part) => part[0] ?? "").slice(0, 2).join("").toUpperCase() || "?";
  return (
    <span className={`avatar-shell relative inline-flex shrink-0 items-center justify-center ${size} ${isLegend ? "legend-avatar-shell" : isOrbit ? "orbit-avatar-shell" : ""}`}>
      {isLegend && (
        <>
          <span className="legend-avatar-ring legend-avatar-ring-one" aria-hidden="true" />
          <span className="legend-avatar-ring legend-avatar-ring-two" aria-hidden="true" />
          {Array.from({ length: 8 }, (_, index) => <span key={index} className={`legend-avatar-spark legend-avatar-spark-${index + 1}`} aria-hidden="true" />)}
        </>
      )}
      {isOrbit && (
        <>
          <span className="orbit-avatar-ring orbit-avatar-ring-one" aria-hidden="true" />
          <span className="orbit-avatar-ring orbit-avatar-ring-two" aria-hidden="true" />
          {Array.from({ length: 4 }, (_, index) => <span key={index} className={`orbit-avatar-spark orbit-avatar-spark-${index + 1}`} aria-hidden="true" />)}
        </>
      )}
      <span className={`avatar-core relative z-[1] flex size-full items-center justify-center overflow-hidden rounded-full border bg-background font-semibold text-accent ${isLegend ? "legend-avatar-core" : isOrbit ? "orbit-avatar-core" : getProfileFrameAvatarClass(frameId)}`}>
        {image ? <img src={image} alt="" className="size-full object-cover" /> : initials}
        {isLegend && <span className="legend-avatar-shine" aria-hidden="true" />}
        {isOrbit && <span className="orbit-avatar-shine" aria-hidden="true" />}
      </span>
    </span>
  );
}
