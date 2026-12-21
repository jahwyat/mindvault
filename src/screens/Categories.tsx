// The Play page: choose how to play (solo, with friends, today's mystery or the road trip), and for a solo run, the categories.
import { useState } from "react";
import type { Category, Profile } from "../../shared/types.ts";
import { useKeys } from "../lib/hooks.ts";
import { sfx } from "../lib/audio.ts";
import { AllToggle, CategoryGrid } from "../components/CategoryGrid.tsx";
import { ShopButtons } from "../components/ShopOverlay.tsx";

interface Props {
  profile: Profile;
  categories: Category[];
  selected: string[];
  onChange: (ids: string[]) => void;
  onStart: () => Promise<void> | void;
  onFriends: () => void;
  onMystery: () => void;
  onTrail: () => void;
  onBack: () => void;
}

export function Categories({ profile, categories, selected, onChange, onStart, onFriends, onMystery, onTrail, onBack }: Props) {
  const [starting, setStarting] = useState(false);

  const start = async () => {
    if (!selected.length || starting) return;
    setStarting(true);
    await onStart();
    setStarting(false);
  };

  useKeys(
    (k) => {
      if (k === "enter" || k === " ") return void start(), true;
      if (k === "escape") return onBack(), true;
    },
    [selected, starting],
  );

  return (
    <div className="screen categories play-page">
      <header className="screen-head">
        <button className="btn ghost" data-back onClick={onBack}>← Menu</button>
        <h2>How do you want to play?</h2>
        <span />
      </header>

      <div className="play-modes">
        <div className="play-mode mode-solo on" aria-current="true">
          <span className="play-mode-icon" aria-hidden>🎯</span>
          <span className="play-mode-text">
            <b>Solo run</b>
            <small>Climb 11 questions to $1,000,000</small>
          </span>
        </div>
        <button className="play-mode mode-friends" onClick={() => (sfx.select(), onFriends())}>
          <span className="play-mode-icon" aria-hidden>👥</span>
          <span className="play-mode-text">
            <b>Play with friends</b>
            <small>Team up, or go head-to-head</small>
          </span>
          {profile.inbox.vs > 0 && <span className="badge">{profile.inbox.vs}</span>}
          <span className="play-mode-go" aria-hidden>›</span>
        </button>
        <button className="play-mode mode-mystery" onClick={() => (sfx.select(), onMystery())}>
          <span className="play-mode-icon" aria-hidden>🕵️</span>
          <span className="play-mode-text">
            <b>Daily Mystery</b>
            <small>{profile.mysteryDone ? "Solved today, back tomorrow" : "A new puzzle every day"}</small>
          </span>
          {!profile.mysteryDone && <span className="badge">NEW</span>}
          <span className="play-mode-go" aria-hidden>›</span>
        </button>
        <button className="play-mode mode-trail" onClick={() => (sfx.select(), onTrail())}>
          <span className="play-mode-icon" aria-hidden>🚗</span>
          <span className="play-mode-text">
            <b>Mystery Road Trip</b>
            <small>
              {profile.trailDone ? "Parked for the night, back tomorrow" : "Drive the week's route across the world"}
              {profile.roadStreak > 0 && ` · 🔥 ${profile.roadStreak}`}
            </small>
          </span>
          {!profile.trailDone && <span className={`badge ${profile.roadStreak > 0 ? "hot" : ""}`}>{profile.roadStreak > 0 ? "STREAK" : "GO"}</span>}
          <span className="play-mode-go" aria-hidden>›</span>
        </button>
      </div>

      <section className="solo-setup">
        <div className="solo-head">
          <div>
            <h3>Pick your categories</h3>
            <p className="muted small">Questions are drawn from everything you pick. One wrong answer ends the run.</p>
          </div>
          <AllToggle categories={categories} selected={selected} onChange={onChange} />
        </div>

        <CategoryGrid categories={categories} selected={selected} onChange={onChange} />

        <footer className="cat-footer">
          <button className="btn play" disabled={!selected.length || starting} onClick={start}>
            {selected.length ? "START RUN" : "PICK AT LEAST ONE"}
          </button>
          <p className="muted small">{categoryBlurb(selected.length, categories.length)}</p>
          <ShopButtons />
        </footer>
      </section>
    </div>
  );
}

export function categoryBlurb(n: number, total: number) {
  if (n === 0) return " ";
  if (n === total) return "Everything: the classic mix";
  return `${n} categor${n === 1 ? "y" : "ies"} selected`;
}
