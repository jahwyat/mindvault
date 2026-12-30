// Full-screen looping brain-scan video behind the menu and sign-in screens. Wide screens get the full 16:9 clip;
// phones get a center crop sized so the whole head fits above the buttons. The clip's background is pure black,
// so it blends into the page with no visible edges.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (cb: () => void) => {
      const m = matchMedia(query);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => matchMedia(query).matches);
}

// The head fills this much of a tall clip's frame, from the top of the skull to the bottom of the neck.
const HEAD_TOP = 0.137;
const HEAD_BOTTOM = 0.925;
const CLIP_RATIO = 798 / 720;

// Where an element rests in the page. Unlike its bounding box, this ignores any entrance animation still moving it.
const restingTop = (e: HTMLElement | null): number => (e ? e.offsetTop + restingTop(e.offsetParent as HTMLElement | null) : 0);

/** On the phone menu, sizes the clip so the whole head sits between the title and the Play button. */
export function useBrainFit() {
  const screen = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = screen.current;
    if (!el) return;
    const fit = () => {
      const title = el.querySelector<HTMLElement>(".menu-brand");
      const play = el.querySelector<HTMLElement>(".menu-play");
      if (!title || !play) return;
      const top = restingTop(title) + title.offsetHeight + 4;
      const room = restingTop(play) - top - 6;
      if (room <= 0) return;
      const height = Math.min(room / (HEAD_BOTTOM - HEAD_TOP), window.innerWidth * CLIP_RATIO * 1.15);
      const spare = room - height * (HEAD_BOTTOM - HEAD_TOP);
      document.body.style.setProperty("--fit-h", `${Math.round(height)}px`);
      document.body.style.setProperty("--fit-top", `${Math.round(top + spare / 2 - height * HEAD_TOP)}px`);
      document.body.classList.add("brain-fit");
    };
    fit();
    const watch = new ResizeObserver(fit);
    for (const child of [el, ...el.children]) watch.observe(child);
    return () => {
      watch.disconnect();
      document.body.classList.remove("brain-fit");
    };
  }, []);
  return screen;
}

export function BrainBackdrop() {
  const tall = useMedia("(max-aspect-ratio: 1/1)");
  const still = useMedia("(prefers-reduced-motion: reduce)");
  const kind = tall ? "tall" : "wide";
  return (
    <div className={`brain-bg ${kind}`} aria-hidden>
      {still ? <img src={`/media/brain-${kind}.jpg`} alt="" /> : <Clip key={kind} kind={kind} />}
      <div className="brain-shade" />
    </div>
  );
}

// The still picture covers the video until frames are really moving, so there is never a blank backdrop.
function Clip({ kind }: { kind: "tall" | "wide" }) {
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!video) return;
    // iOS only autoplays when the muted *attribute* is present at load time.
    video.muted = true;
    video.setAttribute("muted", "");
    // iOS refuses autoplay in Low Power Mode (a tap is allowed) and pauses the clip when the app is left.
    const play = () => {
      if (video.paused) void video.play().catch(() => {});
    };
    play();
    const events = ["visibilitychange", "pageshow", "touchend", "click"];
    for (const e of events) window.addEventListener(e, play, true);
    // On PC the picture can stick after a window goes fullscreen, while the video still says it's playing.
    // If no new frame arrives for two checks in a row, load the clip again.
    let frames = -1;
    let stuck = 0;
    const watch = setInterval(() => {
      if (document.hidden || video.paused) return void (stuck = 0);
      const now = video.getVideoPlaybackQuality?.().totalVideoFrames;
      if (now === undefined) return;
      stuck = now === frames ? stuck + 1 : 0;
      frames = now;
      if (stuck < 2) return;
      stuck = 0;
      video.load();
      play();
    }, 2000);
    return () => {
      clearInterval(watch);
      for (const e of events) window.removeEventListener(e, play, true);
    };
  }, [video]);

  return (
    <>
      <video ref={setVideo} src={`/media/brain-${kind}.mp4`} autoPlay loop muted playsInline preload="auto" onPlaying={() => setPlaying(true)} />
      {!playing && <img src={`/media/brain-${kind}.jpg`} alt="" />}
    </>
  );
}
