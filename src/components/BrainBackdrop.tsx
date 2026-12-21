// Full-screen looping brain-scan video behind the menu and sign-in screens. Wide screens get the full 16:9 clip;
// phones get a center crop sized so the whole head fits above the buttons. The clip's background is pure black,
// so it blends into the page with no visible edges.
import { useCallback, useSyncExternalStore } from "react";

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
      {still ? (
        <img src={`/media/brain-${kind}.jpg`} alt="" />
      ) : (
        <video
          key={kind}
          src={`/media/brain-${kind}.mp4`}
          poster={`/media/brain-${kind}.jpg`}
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
          // iOS only autoplays when the muted *attribute* is present at load time.
          ref={(v) => {
            if (!v) return;
            v.muted = true;
            v.setAttribute("muted", "");
            void v.play().catch(() => {});
          }}
        />
      )}
      <div className="brain-shade" />
    </div>
  );
}
