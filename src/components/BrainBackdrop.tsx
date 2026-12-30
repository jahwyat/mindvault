// Full-screen looping brain-scan video behind the menu and sign-in screens. Wide screens get the full 16:9 clip;
// phones get a center crop sized so the whole head fits above the buttons. The clip's background is pure black,
// so it blends into the page with no visible edges.
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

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
