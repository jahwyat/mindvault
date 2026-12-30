import { useCallback, useEffect, useRef, useState } from "react";
import type { Category, Profile, RunSummary, StartRunResponse } from "../shared/types.ts";
import { ApiError, api, clearCreds, hasCreds } from "./lib/api.ts";
import { sfx } from "./lib/audio.ts";
import { APP_VERSION, isApp, keep, setReminder, syncReminders } from "./lib/native.ts";
import { listenForPush, registerPush } from "./lib/push.ts";
import { load, save } from "./lib/storage.ts";
import { useSwipeBack } from "./lib/swipeBack.ts";
import { Welcome } from "./screens/Welcome.tsx";
import { Menu } from "./screens/Menu.tsx";
import { Categories } from "./screens/Categories.tsx";
import { Game } from "./screens/Game.tsx";
import { Results } from "./screens/Results.tsx";
import { Friends } from "./screens/Friends.tsx";
import { Room } from "./screens/Room.tsx";
import { Shop, type Tab } from "./screens/Shop.tsx";
import { Account } from "./screens/Account.tsx";
import { CaseGift } from "./components/CaseGift.tsx";
import { ShopContext, ShopOverlay } from "./components/ShopOverlay.tsx";
import { Mystery } from "./screens/Mystery.tsx";
import { Trail } from "./screens/Trail.tsx";
import { FriendsDrawer, Social, type SocialTab } from "./screens/Social.tsx";
import { VsGame } from "./screens/VsGame.tsx";
import { CreatePinPrompt, SettingsButton } from "./components/Settings.tsx";
import { BrainBackdrop } from "./components/BrainBackdrop.tsx";
import { Intro, shouldShowIntro } from "./components/Intro.tsx";
import { GiftPopup } from "./components/Gifts.tsx";
import { NotifyPrompt } from "./components/NotifyPrompt.tsx";
import { PlayerCardHost } from "./components/PlayerCard.tsx";

type Screen =
  | { name: "loading" }
  | { name: "update" }
  | { name: "offline"; message: string }
  | { name: "welcome" }
  | { name: "menu" }
  | { name: "categories" }
  | { name: "game"; start: StartRunResponse }
  | { name: "results"; summary: RunSummary }
  | { name: "friends" }
  | { name: "shop" }
  | { name: "locker" }
  | { name: "mystery" }
  | { name: "trail" }
  | { name: "social"; tab: SocialTab }
  | { name: "vs"; id: string }
  | { name: "account" }
  | { name: "room"; code: string };

const BRAIN_SCREENS = new Set<Screen["name"]>(["loading", "welcome", "menu"]);

/** Deep link: /join/ABCD (room invite). */
function readDeepLink(): { join?: string } {
  const m = location.pathname.match(/^\/join\/([A-Za-z]{4}|[A-Za-z]{12})\/?$/);
  return m ? { join: m[1].toUpperCase() } : {};
}
const setPath = (path: string) => {
  if (location.pathname !== path) history.replaceState(null, "", path);
};

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: "loading" });
  const [profile, setProfile] = useState<Profile | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [selected, setSelected] = useState<string[]>(() => load<string[]>("categories", []));
  const [pendingRoom, setPendingRoom] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [muted, setMuted] = useState(sfx.muted);
  const [friendsOpen, setFriendsOpen] = useState(false);
  /** Free cases a run just earned: shown as a popup so they never land silently. */
  const [gift, setGift] = useState<string[] | null>(null);
  /** The shop opened over the current screen (Play page, co-op lobby), on this tab. */
  const [shopOver, setShopOver] = useState<Tab | null>(null);
  const [intro, setIntro] = useState(shouldShowIntro);
  const endIntro = useCallback(() => setIntro(false), []);
  useSwipeBack();

  /** Where to go once we have a profile: a pending invite wins over the menu. */
  const home = useCallback(
    (room: string | null = pendingRoom) => {
      if (room) {
        setPendingRoom(null);
        setPath(`/join/${room}`);
        setScreen({ name: "room", code: room });
      } else {
        setPath("/");
        setScreen({ name: "menu" });
      }
    },
    [pendingRoom],
  );

  const boot = useCallback(async () => {
    setScreen({ name: "loading" });
    const deep = readDeepLink();
    try {
      if (isApp && (await api.config()).minApp > APP_VERSION) return setScreen({ name: "update" });
      const cats = await api.categories();
      setCategories(cats);
      setSelected((s) => {
        const valid = s.filter((id) => cats.some((c) => c.id === id));
        return valid.length ? valid : cats.map((c) => c.id);
      });
      if (deep.join) setPendingRoom(deep.join);
      // localStorage wiped (e.g. Safari's 7-day cleanup)? The long-lived cookie still knows us.
      if (!hasCreds()) await api.restoreSession();
      if (!hasCreds()) {
        if (!deep.join) setPath("/");
        return setScreen({ name: "welcome" });
      }
      setProfile(await api.me());
      home(deep.join ?? null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        clearCreds();
        return setScreen({ name: "welcome" });
      }
      setScreen({ name: "offline", message: (e as Error).message });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => void boot(), [boot]);

  // Browsers only allow audio after a user gesture.
  useEffect(() => {
    const unlock = () => sfx.unlock();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const startRun = useCallback(async (cats: string[]) => {
    try {
      const start = await api.startRun(cats);
      sfx.whoosh();
      setScreen({ name: "game", start });
    } catch (e) {
      setToast((e as Error).message);
    }
  }, []);

  const refreshProfile = useCallback(() => {
    void api.me().then(setProfile).catch(() => {});
  }, []);
  const onGift = useCallback(
    (cases: string[]) => {
      setGift(cases);
      refreshProfile();
    },
    [refreshProfile],
  );
  const openShop = useCallback((tab: Tab = "cases") => setShopOver(tab), []);

  // On the menu, check every so often for new challenges and friend requests (the badges).
  useEffect(() => {
    if (screen.name !== "menu") return;
    const t = setInterval(refreshProfile, 20_000);
    return () => clearInterval(t);
  }, [screen.name, refreshProfile]);

  const latest = useRef(profile);
  latest.current = profile;
  // iPhone notifications: keep reminders matched to today's progress, and open invites when tapped.
  const [tapped, setTapped] = useState<string | null>(null);
  useEffect(() => listenForPush(setTapped), []);
  useEffect(() => {
    if (!tapped || !profile || screen.name === "loading") return;
    setTapped(null);
    home(tapped);
  }, [tapped, profile, screen.name, home]);
  useEffect(() => {
    if (profile) void syncReminders(profile);
  }, [profile?.id, profile?.mysteryDone, profile?.trailDone, profile?.roadStreak]);
  useEffect(() => {
    if (profile) void registerPush(false);
  }, [profile?.id]);
  useEffect(() => {
    if (!isApp) return;
    // Leaving re-plans too (from what's already known, iOS may pause us), so a reminder counts from the last visit.
    const back = () => {
      if (document.visibilityState !== "visible") {
        if (latest.current) void syncReminders(latest.current);
      } else if (hasCreds()) void api.me().then((p) => (setProfile(p), syncReminders(p)), () => {});
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, []);
  useEffect(() => {
    if (screen.name === "menu") refreshProfile();
  }, [screen.name, refreshProfile]);

  const updateSelected = (ids: string[]) => {
    setSelected(ids);
    save("categories", ids);
  };

  const changeMuted = (m: boolean) => {
    sfx.setMuted(m);
    setMuted(m);
  };

  const signedOut = () => {
    if (isApp) {
      void setReminder(false);
      keep("notify", null); // whoever signs in next is asked for themselves
    }
    setProfile(null);
    setPath("/");
    setScreen({ name: "welcome" });
  };

  let view: React.ReactNode = null;
  switch (screen.name) {
    case "loading":
      view = <div className="screen center"><div className="spinner" /></div>;
      break;
    case "update":
      view = (
        <div className="screen center">
          <h2>Time to update</h2>
          <p className="muted">This version of Mindvault is too old to play. Get the newest one from the App Store.</p>
        </div>
      );
      break;
    case "offline":
      view = (
        <div className="screen center offline">
          <div className="offline-icon">⚡</div>
          <h2>Can't reach the game server</h2>
          <p className="muted">{screen.message}</p>
          <button className="btn primary" onClick={boot}>Try again</button>
        </div>
      );
      break;
    case "welcome":
      view = (
        <Welcome
          onSignedIn={(p) => {
            setProfile(p);
            home();
          }}
        />
      );
      break;
    case "menu":
      view = (
        <Menu
          profile={profile!}
          categories={categories}
          onPlay={() => setScreen({ name: "categories" })}
          onShop={() => setScreen({ name: "shop" })}
          onLocker={() => setScreen({ name: "locker" })}
          onJoinRoom={(code) => home(code)}
          onAccount={() => setScreen({ name: "account" })}
        />
      );
      break;
    case "categories":
      view = (
        <Categories
          profile={profile!}
          categories={categories}
          selected={selected}
          onChange={updateSelected}
          onStart={() => startRun(selected)}
          onFriends={() => setScreen({ name: "social", tab: profile?.inbox.vs ? "vs" : "coop" })}
          onMystery={() => setScreen({ name: "mystery" })}
          onTrail={() => setScreen({ name: "trail" })}
          onBack={() => setScreen({ name: "menu" })}
        />
      );
      break;
    case "game":
      view = (
        <Game
          key={screen.start.run.id}
          start={screen.start}
          player={profile ?? undefined}
          canRate={profile?.canRate ?? false}
          onFinish={(summary) => {
            setProfile(summary.profile);
            setScreen({ name: "results", summary });
          }}
          onPlayAgain={(summary) => {
            setProfile(summary.profile);
            void startRun(selected);
          }}
          onExit={() => setScreen({ name: "menu" })}
          onGift={onGift}
          onError={(msg) => {
            setToast(msg);
            void boot();
          }}
        />
      );
      break;
    case "results":
      view = <Results key={screen.summary.runId} summary={screen.summary} onPlayAgain={() => startRun(selected)} onMenu={() => setScreen({ name: "menu" })} />;
      break;
    case "account":
      view = <Account profile={profile!} categories={categories} onProfile={setProfile} onShop={() => setScreen({ name: "shop" })} onBack={() => setScreen({ name: "menu" })} />;
      break;
    case "social":
      view = (
        <Social
          profile={profile!}
          selected={selected}
          onEnterRoom={(code) => home(code)}
          tab={screen.tab}
          onTab={(tab) => setScreen({ name: "social", tab })}
          onPlay={(id) => setScreen({ name: "vs", id })}
          onBack={() => {
            refreshProfile();
            setScreen({ name: "categories" });
          }}
        />
      );
      break;
    case "vs":
      view = (
        <VsGame
          matchId={screen.id}
          answerFx={profile?.cosmetics.answer ?? null}
          onExit={() => {
            refreshProfile();
            setScreen({ name: "social", tab: "vs" });
          }}
        />
      );
      break;
    case "trail":
      view = (
        <Trail
          profile={profile!}
          onGift={onGift}
          onBack={() => {
            refreshProfile();
            setScreen({ name: "categories" });
          }}
        />
      );
      break;
    case "mystery":
      view = (
        <Mystery
          onGift={onGift}
          onBack={() => {
            refreshProfile();
            setScreen({ name: "categories" });
          }}
        />
      );
      break;
    case "locker":
      view = (
        <Shop
          profile={profile!}
          mode="locker"
          onShop={() => setScreen({ name: "shop" })}
          onBack={() => {
            refreshProfile();
            setScreen({ name: "menu" });
          }}
        />
      );
      break;
    case "shop":
      view = (
        <Shop
          profile={profile!}
          onBack={() => {
            refreshProfile();
            setScreen({ name: "menu" });
          }}
        />
      );
      break;
    case "friends":
      view = <Friends selected={selected} onEnterRoom={(code) => home(code)} onBack={() => setScreen({ name: "menu" })} />;
      break;
    case "room":
      view = (
        <Room
          code={screen.code}
          categories={categories}
          onLeave={() => {
            refreshProfile();
            home(null);
          }}
          onProfileChanged={refreshProfile}
          onGift={onGift}
          canRate={profile?.canRate ?? false}
        />
      );
      break;
  }

  return (
    <>
      {/* The brain-scan video is the backdrop for the front door (sign-in and menu); other screens keep the glow. */}
      {BRAIN_SCREENS.has(screen.name) ? (
        <BrainBackdrop />
      ) : (
        <div className="bg" aria-hidden>
          <div className="bg-orb a" />
          <div className="bg-orb b" />
          <div className="bg-orb c" />
          <div className="bg-grain" />
        </div>
      )}
      {intro && <Intro onDone={endIntro} />}
      <SettingsButton onFriends={profile && screen.name !== "welcome" && screen.name !== "loading" ? () => setFriendsOpen((o) => !o) : undefined} friendRequests={profile?.inbox.friends ?? 0} profile={profile} muted={muted} onMuted={changeMuted} onProfile={setProfile} onSignedOut={signedOut} />
      {profile && !profile.hasPin && !profile.hasApple && screen.name !== "welcome" && screen.name !== "loading" && <CreatePinPrompt profile={profile} onProfile={setProfile} />}
      <ShopContext.Provider value={{ freeCases: profile?.freeCases ?? 0, open: openShop }}>
      <main key={screen.name === "game" ? "game" : screen.name === "room" ? `room-${screen.code}` : screen.name === "vs" ? `vs-${screen.id}` : screen.name} className="stage">
        {view}
      </main>
      </ShopContext.Provider>
      {toast && <div className="toast" role="status">{toast}</div>}
      {profile && <PlayerCardHost me={profile.id} owner={profile.reports !== undefined} />}
      {isApp && profile && screen.name === "menu" && <NotifyPrompt profile={profile} />}
      {profile && screen.name === "menu" && <GiftPopup profile={profile} onDone={refreshProfile} />}
      {friendsOpen && profile && (
        <FriendsDrawer
          profile={profile}
          onClose={() => {
            setFriendsOpen(false);
            refreshProfile();
          }}
          onPlay={(id) => {
            // Mid-run, sending a challenge shouldn't yank you out; you can play it from VS after.
            if (screen.name !== "game" && screen.name !== "room" && screen.name !== "vs") setScreen({ name: "vs", id });
            else setToast("Challenge sent! Play your 10 from Play with friends → VS.");
          }}
        />
      )}
      {shopOver && profile && (
        <ShopOverlay
          profile={profile}
          tab={shopOver}
          onClose={() => {
            setShopOver(null);
            refreshProfile();
          }}
        />
      )}
      {gift && (
        <CaseGift
          cases={gift}
          onOpen={() => {
            setGift(null);
            setShopOver("locker");
          }}
          onClose={() => {
            setGift(null);
            refreshProfile();
          }}
        />
      )}
    </>
  );
}
