import { useEffect, useRef, useState } from "react";
import { COSMETIC_BY_ID, RUNS_PER_RANDOM_CASE, WINS_PER_FREE_CASE, type Cosmetic } from "../../shared/cosmetics.ts";
import { LADDER, formatMoney, formatMoneyShort } from "../../shared/ladder.ts";
import type { Category, Profile, RecentRun } from "../../shared/types.ts";
import { api } from "../lib/api.ts";
import { sfx } from "../lib/audio.ts";
import { useKeys } from "../lib/hooks.ts";
import { Avatar, Name } from "../components/Cosmetics.tsx";
import { RankBadge } from "../components/RankBadge.tsx";
import { TitleSelect } from "../components/TitleSelect.tsx";

interface Props {
  profile: Profile;
  categories: Category[];
  onProfile: (p: Profile) => void;
  onShop: () => void;
  onBack: () => void;
}

const AVATAR_PX = 256;

/** Centre-crop to a square and shrink, so uploads stay small no matter what the phone camera produced. */
async function toAvatarDataUrl(file: File): Promise<string> {
  const bmp = await createImageBitmap(file).catch(() => {
    throw new Error("Couldn't read that picture. Try a JPEG or PNG.");
  });
  const side = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = AVATAR_PX;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, AVATAR_PX, AVATAR_PX);
  bmp.close();
  const webp = canvas.toDataURL("image/webp", 0.85);
  return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", 0.85);
}

export function Account({ profile, categories, onProfile, onShop, onBack }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(profile.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [runs, setRuns] = useState<RecentRun[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [owned, setOwned] = useState<string[]>([]);
  useEffect(() => {
    api.recentRuns().then(setRuns, () => setRuns([]));
    api.shop().then((s) => setOwned(s.owned), () => {});
  }, []);
  // Case and special titles first, then rank titles from your highest rank down.
  const titles = (owned.map((id) => COSMETIC_BY_ID.get(id)).filter((c) => c?.slot === "title") as Cosmetic[]).sort((a, b) =>
    a.rankTier === undefined ? -1 : b.rankTier === undefined ? 1 : b.rankTier - a.rankTier,
  );
  const pickTitle = (id: string | null) => act(async () => (await api.equip("title", id), api.me()));
  useKeys((k) => {
    if (k === "escape" && !editing) return onBack(), true;
  }, [editing]);

  const act = async (fn: () => Promise<Profile>) => {
    setBusy(true);
    setError(null);
    try {
      onProfile(await fn());
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = draft.trim();
    if (!n || n === profile.name) return setEditing(false);
    if (await act(() => api.rename(n))) {
      sfx.select();
      setEditing(false);
    }
  };

  const pickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    await act(async () => api.setAvatar(await toAvatarDataUrl(file)));
    sfx.sparkle();
  };

  const p = profile;
  const accuracy = p.questionsAnswered ? Math.round((100 * p.questionsCorrect) / p.questionsAnswered) : null;
  const catById = new Map(categories.map((c) => [c.id, c]));
  const cats = p.categoryStats
    .filter((s) => s.answered > 0 && catById.has(s.categoryId))
    .map((s) => ({ ...s, cat: catById.get(s.categoryId)!, pct: s.correct / s.answered }));
  const ranked = cats.filter((c) => c.answered >= 5).sort((a, b) => b.pct - a.pct);
  const strongest = ranked[0]?.categoryId;
  const nemesis = ranked.length > 1 && ranked[0].pct - ranked[ranked.length - 1].pct >= 0.1 ? ranked[ranked.length - 1].categoryId : undefined;
  const icon = p.cosmetics.icon ? COSMETIC_BY_ID.get(p.cosmetics.icon) : null;

  return (
    <div className="screen account">
      <header className="account-head">
        <button className="btn ghost" data-back onClick={onBack}>← Back</button>
        <h2>Account</h2>
      </header>

      <section className="account-id">
        <div className="account-avatar">
          <Avatar player={p} size={112} />
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={pickFile} />
          <div className="account-avatar-actions">
            <button className="btn small" disabled={busy} onClick={() => fileRef.current?.click()}>
              {p.cosmetics.picture ? "Change picture" : "📷 Add picture"}
            </button>
            {p.cosmetics.picture && (
              <button className="btn small ghost" disabled={busy} onClick={() => void act(() => api.removeAvatar())}>
                Remove
              </button>
            )}
          </div>
          {icon && p.cosmetics.picture && (
            <p className="fine">
              Your {icon.value} icon is showing instead.{" "}
              <button className="linklike" disabled={busy} onClick={() => void act(async () => (await api.equip("icon", null), api.me()))}>
                Show my picture
              </button>
            </p>
          )}
        </div>

        <div className="account-who">
          {editing ? (
            <form onSubmit={saveName} className="rename account-rename">
              <input autoFocus maxLength={20} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Name" />
              <button className="btn small primary" disabled={busy}>Save</button>
              <button type="button" className="btn small ghost" onClick={() => { setEditing(false); setError(null); }}>Cancel</button>
            </form>
          ) : (
            <div className="account-name">
              <Name name={p.name} style={p.cosmetics.name} />
              <button className="btn small ghost" onClick={() => { setDraft(p.name); setEditing(true); }}>✎ Change display name</button>
            </div>
          )}
          <p className="fine">Sign-in name: <b>{p.accountName}</b> (use it with your PIN on a new device; it never changes)</p>
          <TitleSelect current={p.cosmetics.title} titles={titles} disabled={busy} onPick={(id) => void pickTitle(id)} />
          <RankBadge lifetime={p.lifetimeEarnings} />
          <p className="fine">Playing since {new Date(p.createdAt).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}</p>
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      </section>

      <section className="account-money">
        <div className="money-card">
          <span className="stat-label">Lifetime earnings</span>
          <span className="money big">{formatMoney(p.lifetimeEarnings)}</span>
        </div>
        <div className="money-card">
          <span className="stat-label">Balance</span>
          <span className="money big">{formatMoney(p.balance)}</span>
          <button className="linklike small" onClick={onShop}>Spend it in the shop →</button>
        </div>
      </section>

      <section>
        <h3 className="account-h">Free cases</h3>
        <FreeCaseMeter wins={p.millionaires} runs={p.runsPlayed} />
        <p className="fine">Every new rank you reach drops a free case too.</p>
      </section>

      <section>
        <h3 className="account-h">Stats</h3>
        <div className="stats account-stats">
          <Stat label="Millionaire wins" value={p.millionaires ? `💎 ${p.millionaires}` : "0"} />
          <Stat label="Best run" value={formatMoneyShort(p.bestRun)} />
          <Stat label="Highest rung" value={p.highestRung ? formatMoneyShort(LADDER[p.highestRung - 1].prize) : "—"} sub={p.highestRung ? `${p.highestRung} of ${LADDER.length}` : undefined} />
          <Stat label="Runs" value={p.runsPlayed.toLocaleString()} />
          <Stat label="Accuracy" value={accuracy === null ? "—" : `${accuracy}%`} />
          <Stat label="Answered" value={p.questionsAnswered.toLocaleString()} sub={`${p.questionsCorrect.toLocaleString()} right`} />
          <Stat label="Fastest" value={p.fastestMs === null ? "—" : `${(p.fastestMs / 1000).toFixed(1)}s`} sub="correct answer" />
          <Stat label="Lightning streak" value={p.bestLightningStreak ? `⚡ ${p.bestLightningStreak}` : "—"} sub="in a row" />
        </div>
      </section>

      <section>
        <h3 className="account-h">By category</h3>
        {cats.length === 0 ? (
          <p className="muted">Play a run and your categories show up here.</p>
        ) : (
          <div className="cat-stats">
            {cats.map((c) => (
              <div key={c.categoryId} className="cat-stat" style={{ "--c": c.cat.color } as React.CSSProperties}>
                <span className="cat-stat-name">
                  {c.cat.icon} {c.cat.name}
                  {c.categoryId === strongest && <span className="cat-tag good">Strongest</span>}
                  {c.categoryId === nemesis && <span className="cat-tag bad">Nemesis</span>}
                </span>
                <span className="cat-bar"><span style={{ transform: `scaleX(${c.pct})` }} /></span>
                <span className="cat-num">{Math.round(c.pct * 100)}%</span>
                <span className="cat-count muted">{c.correct}/{c.answered}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h3 className="account-h">Recent runs</h3>
        {!runs ? (
          <div className="spinner" />
        ) : runs.length === 0 ? (
          <p className="muted">No runs yet.</p>
        ) : (
          <ul className="recent-runs">
            {runs.map((r) => (
              <li key={r.id} className={`recent ${r.outcome}`}>
                <span className="recent-when">{when(r.endedAt)}</span>
                <span className="recent-mode">{r.mode === "coop" ? "👥 Co-op" : "Solo"}</span>
                <span className="recent-what">
                  {r.outcome === "won" ? "🏆 Won the million" : `${r.outcome === "timeout" ? "Ran out of time" : "Missed"} on ${formatMoneyShort(LADDER[Math.min(r.cleared, LADDER.length - 1)].prize)}`}
                </span>
                <span className="recent-pay money">{r.payout ? `+${formatMoney(r.payout)}` : "$0"}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function when(t: number) {
  const mins = Math.round((Date.now() - t) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="stat">
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
      {sub && <div className="stat-sub">{sub}</div>}
    </div>
  );
}

/** Progress toward free cases: a random case every 100 runs played and every 10 million-dollar wins. */
function FreeCaseMeter({ wins, runs }: { wins: number; runs: number }) {
  const rows = [
    { icon: "🎲", n: runs % RUNS_PER_RANDOM_CASE, of: RUNS_PER_RANDOM_CASE, text: "runs played to a free case" },
    { icon: "🎁", n: wins % WINS_PER_FREE_CASE, of: WINS_PER_FREE_CASE, text: "million-dollar wins to a free case" },
  ];
  return (
    <div className="free-meters">
      {rows.map((r) => (
        <div key={r.icon} className="free-meter">
          <span className="free-meter-icon" aria-hidden>{r.icon}</span>
          <span className="free-meter-text"><b>{r.n}/{r.of}</b> {r.text}</span>
          <span className="free-meter-bar" aria-hidden><span style={{ transform: `scaleX(${r.n / r.of})` }} /></span>
        </div>
      ))}
    </div>
  );
}
