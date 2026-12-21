import type { Category } from "../../shared/types.ts";
import { sfx } from "../lib/audio.ts";

interface Props {
  categories: Category[];
  selected: string[];
  /** Omit for a read-only view (e.g. a guest watching the host pick). */
  onChange?: (ids: string[]) => void;
  compact?: boolean;
}

export function CategoryGrid({ categories, selected, onChange, compact }: Props) {
  const toggle = (id: string) => {
    if (!onChange) return;
    sfx.click();
    onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);
  };
  return (
    <div className={`cat-grid ${compact ? "compact" : ""} ${onChange ? "" : "readonly"}`}>
      {categories.map((c, i) => {
        const on = selected.includes(c.id);
        return (
          <button
            key={c.id}
            className={`cat ${on ? "on" : ""}`}
            style={{ "--c": c.color, animationDelay: `${i * 20}ms` } as React.CSSProperties}
            onClick={() => toggle(c.id)}
            aria-pressed={on}
            disabled={!onChange}
          >
            <span className="cat-icon">{c.icon}</span>
            <span className="cat-name">{c.name}</span>
            <span className="cat-check" aria-hidden>✓</span>
          </button>
        );
      })}
    </div>
  );
}

export function AllToggle({ categories, selected, onChange }: { categories: Category[]; selected: string[]; onChange: (ids: string[]) => void }) {
  const allOn = selected.length === categories.length;
  return (
    <button className="btn ghost" onClick={() => { sfx.click(); onChange(allOn ? [] : categories.map((c) => c.id)); }}>
      {allOn ? "Clear" : "All"}
    </button>
  );
}
