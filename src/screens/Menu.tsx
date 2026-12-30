// Main menu, laid out around the brain-scan video: on wide screens "Play" sits to the left of the brain and
// "You" (stats, shop, locker) to the right; on phones the brain sits up top and everything stacks below it.
import { useBrainFit } from "../components/BrainBackdrop.tsx";
import { formatMoney } from "../../shared/ladder.ts";
import type { Category, Profile } from "../../shared/types.ts";
import { QuestionBox } from "../components/QuestionBox.tsx";
import { RoomInvites } from "../components/RoomInvites.tsx";
import { sfx } from "../lib/audio.ts";
import { useKeys } from "../lib/hooks.ts";
import { Logo } from "../components/Logo.tsx";
import { Avatar, Name, Title } from "../components/Cosmetics.tsx";
import { RankBadge } from "../components/RankBadge.tsx";

interface Props {
  profile: Profile;
  categories: Category[];
  onPlay: () => void;
  onShop: () => void;
  onLocker: () => void;
  onJoinRoom: (code: string) => void;
  onAccount: () => void;
}

/** A big, labeled menu button: icon, name, and a one-line description of what it does. */
export function Tile({ icon, title, sub, badge, tone, onClick }: { icon: string; title: string; sub: string; badge?: string | number | null; tone: string; onClick: () => void }) {
  return (
    <button className={`menu-tile tone-${tone}`} onClick={() => (sfx.select(), onClick())}>
      <span className="menu-tile-icon" aria-hidden>{icon}</span>
      <span className="menu-tile-text">
        <b>{title}</b>
        <small>{sub}</small>
      </span>
      {badge ? <span className="badge">{badge}</span> : null}
    </button>
  );
}

export function Menu({ profile, categories, onJoinRoom, onPlay, onShop, onLocker, onAccount }: Props) {
  const play = () => {
    sfx.select();
    onPlay();
  };
  useKeys(
    (k) => {
      if (k === "enter" || k === " ") return play(), true;
    },
    [],
  );

  const openAccount = () => {
    sfx.click();
    onAccount();
  };

  const screen = useBrainFit();

  return (
    <div ref={screen} className="screen menu-v2">
      <header className="menu-brand">
        <Logo big />
      </header>

      <aside className="menu-side">
        {/* The whole card opens your account, stats and picture; Shop and Locker are their own buttons. */}
        <section className="menu-panel menu-me" aria-label="You" onClick={openAccount}>
          <button className="player-name" onClick={(e) => (e.stopPropagation(), openAccount())} title="Your account, stats and picture" aria-label={`${profile.name}: account, stats and picture`}>
            <Avatar player={profile} size={56} />
            <span className="player-name-text">
              <Name name={profile.name} style={profile.cosmetics.name} />
              {profile.cosmetics.title && <Title id={profile.cosmetics.title} />}
            </span>
          </button>
          <div className="me-rank">
            <RankBadge lifetime={profile.lifetimeEarnings} ladder={false} />
            {profile.millionaires > 0 && <div className="millionaire-badge">💎 {profile.millionaires}× Millionaire</div>}
          </div>
          <div className="me-money">
            <div>
              <span className="lifetime-label">Lifetime earnings</span>
              <span className="lifetime money">{formatMoney(profile.lifetimeEarnings)}</span>
            </div>
            <div>
              <span className="lifetime-label">Balance</span>
              <span className="me-balance money">{formatMoney(profile.balance)}</span>
            </div>
          </div>
          <div className="me-buttons">
            <button className="me-btn" onClick={(e) => (e.stopPropagation(), sfx.select(), onShop())}>
              <span aria-hidden>🛍</span> Shop
            </button>
            <button className="me-btn" onClick={(e) => (e.stopPropagation(), sfx.select(), onLocker())}>
              <span aria-hidden>🎒</span> Locker
              {profile.freeCases > 0 && <span className="badge">+{profile.freeCases}</span>}
            </button>
          </div>
        </section>

        <section className="menu-panel menu-play" aria-label="Play">
          <button className="btn play" onClick={play}>PLAY</button>
          {profile.inbox.vs > 0 && <p className="menu-notice">⚔️ {profile.inbox.vs} friend challenge{profile.inbox.vs === 1 ? "" : "s"} waiting</p>}
          {!profile.mysteryDone && <p className="menu-notice">🕵️ Daily Mystery ready</p>}
          {!profile.trailDone &&
            (profile.roadStreak > 0 ? (
              <p className="menu-notice urgent">🔥 Your {profile.roadStreak}-day road streak ends at midnight. Drive today's leg!</p>
            ) : (
              <p className="menu-notice">🚗 Road Trip leg waiting</p>
            ))}
        </section>
      </aside>

      <QuestionBox categories={categories} />
      <RoomInvites onJoin={onJoinRoom} />
    </div>
  );
}
