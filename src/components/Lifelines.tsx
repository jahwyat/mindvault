// The lifeline bar under the answers, used by solo runs and co-op rooms.
import { LIFELINES, LIFELINES_PER_RUN, type LifelineCounts, type LifelineId } from "../../shared/lifelines.ts";

interface Props {
  counts: LifelineCounts;
  /** Already used on this question. */
  used: Set<LifelineId>;
  /** How many answers are out of play, to know when 50/50 or Remove One no longer make sense. */
  removedCount: number;
  disabled: boolean;
  /** This player's one lifeline for the question is spent, so the rest grey out. */
  spent: boolean;
  /** Lifelines left this run. */
  left: number;
  busy: LifelineId | null;
  onUse: (kind: LifelineId) => void;
}

export function LifelineBar({ counts, used, removedCount, disabled, spent, left, busy, onUse }: Props) {
  const owned = LIFELINES.filter((l) => (counts[l.id] ?? 0) > 0 || used.has(l.id));
  if (!owned.length) return null;
  const blocked = (id: LifelineId) => (id === "fifty" && removedCount > 0) || (id === "remove" && removedCount >= 2) || (id === "double" && removedCount >= 3);
  return (
    <div className="lifeline-bar" role="toolbar" aria-label="Lifelines">
      {owned.map((l) => {
        const n = counts[l.id] ?? 0;
        const isUsed = used.has(l.id);
        return (
          <button
            key={l.id}
            className={`lifeline ${isUsed ? "used" : ""} ${busy === l.id ? "busy" : ""}`}
            disabled={disabled || spent || left <= 0 || isUsed || n <= 0 || blocked(l.id) || busy !== null}
            onClick={() => onUse(l.id)}
            title={`${l.label}: ${l.blurb}`}
          >
            <span className="lifeline-icon" aria-hidden>{l.icon}</span>
            <span className="lifeline-label">{l.label}</span>
            <span className="lifeline-count">{isUsed ? "✓" : `×${n}`}</span>
          </button>
        );
      })}
      <span className={`lifeline-left ${left <= 0 ? "none" : ""}`}>{left <= 0 ? "No lifelines left this run" : `${left} of ${LIFELINES_PER_RUN} left this run · 1 per question`}</span>
    </div>
  );
}
