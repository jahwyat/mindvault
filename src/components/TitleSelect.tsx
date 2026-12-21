// Title dropdown: shows your current title (or None); opens a list of every title you own.
import { useEffect, useRef, useState } from "react";
import type { Cosmetic } from "../../shared/cosmetics.ts";
import { Title } from "./Cosmetics.tsx";

interface Props {
  current: string | null;
  titles: Cosmetic[];
  disabled?: boolean;
  onPick: (id: string | null) => void;
}

export function TitleSelect({ current, titles, disabled, onPick }: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), setOpen(false));
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc, true);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc, true);
    };
  }, [open]);

  const pick = (id: string | null) => {
    setOpen(false);
    if (id !== current) onPick(id);
  };

  return (
    <div className="title-select" ref={ref}>
      <span className="fine">Title</span>
      <button className="title-select-btn" aria-haspopup="listbox" aria-expanded={open} disabled={disabled} onClick={() => setOpen((o) => !o)}>
        {current ? <Title id={current} /> : <span className="title-none">None</span>}
        <span className="title-caret" aria-hidden>▾</span>
      </button>
      {open && (
        <ul className="title-menu" role="listbox" aria-label="Your titles">
          <li>
            <button role="option" aria-selected={!current} className={!current ? "on" : ""} onClick={() => pick(null)}>
              <span className="title-none">None</span>
            </button>
          </li>
          {titles.map((t) => (
            <li key={t.id}>
              <button role="option" aria-selected={current === t.id} className={current === t.id ? "on" : ""} onClick={() => pick(t.id)}>
                <Title id={t.id} />
              </button>
            </li>
          ))}
          {!titles.length && <li className="title-menu-empty">No titles yet. They drop from cases.</li>}
        </ul>
      )}
    </div>
  );
}
