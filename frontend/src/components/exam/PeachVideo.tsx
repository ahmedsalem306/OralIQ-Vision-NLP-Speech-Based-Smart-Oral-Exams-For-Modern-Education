import { useEffect, useRef, useState } from "react";
import clips from "../../../public/khokha/clips/index.json";

export type PeachCue = { clip: string; serial: number };
type Clip = { in?: number; out?: number; silent: boolean; src: string };
const assets: Record<string, Clip> = clips;
export function availableClip(preferred: string, fallback: string) {
  return assets[preferred] ? preferred : fallback;
}

export function PeachVideo({ cue, ended, playing, unavailable, className = "", zoom = 1 }: {
  cue: PeachCue; ended?: () => void; playing?: () => void; unavailable?: () => void; className?: string; zoom?: number;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [blocked, setBlocked] = useState(false);
  const retry = useRef<() => void>(() => {});
  const onEnd = useRef(ended);
  onEnd.current = ended;
  const callbacks = useRef({ playing, unavailable });
  callbacks.current = { playing, unavailable };
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const asset = assets[cue.clip] || assets.waiting;
    let active = true;
    let starting = false;
    let timer: number | undefined;
    setBlocked(false);
    const finish = () => {
      if (active && !asset.silent) { active = false; clearTimeout(timer); video.pause(); setBlocked(false); onEnd.current?.(); }
    };
    const cutoff = () => { if (asset.out && video.currentTime >= asset.out) finish(); };
    const started = () => { if (!asset.silent) callbacks.current.playing?.(); };
    const play = () => {
      if (!active || starting || !video.paused) return;
      starting = true;
      clearTimeout(timer);
      if (video.readyState >= 1) video.currentTime = asset.in || 0;
      // Call play directly inside a real gesture when Safari blocks audible playback.
      video.play().then(() => {
        starting = false;
        if (!active) return;
        setBlocked(false);
        if (!asset.silent) timer = window.setTimeout(finish, 9500);
      }).catch(error => {
        starting = false;
        if (!active) return;
        if (error?.name === "NotAllowedError") { setBlocked(true); callbacks.current.unavailable?.(); return; }
        if (error?.name !== "AbortError") finish();
      });
    };
    const interact = () => { if (active && cue.clip !== "waiting" && video.paused) play(); };
    const metadata = () => { if (video.currentTime < (asset.in || 0)) video.currentTime = asset.in || 0; if (cue.clip !== "waiting") play(); };
    retry.current = play;
    video.muted = asset.silent;
    video.loop = asset.silent;
    // Keep the preview calm instead of repeatedly jumping back to the start.
    const stillPreview = cue.clip === "waiting";
    if (stillPreview) video.loop = false;
    video.addEventListener("loadedmetadata", metadata);
    video.addEventListener("playing", started);
    video.addEventListener("ended", finish);
    video.addEventListener("error", finish);
    video.addEventListener("timeupdate", cutoff);
    document.addEventListener("pointerup", interact, true);
    document.addEventListener("keydown", interact, true);
    video.src = "/khokha/" + asset.src.replace(/^\.\//, "");
    if (!stillPreview) play();
    return () => {
      active = false; clearTimeout(timer); video.pause();
      retry.current = () => {};
      video.removeEventListener("loadedmetadata", metadata);
      video.removeEventListener("playing", started);
      video.removeEventListener("ended", finish);
      video.removeEventListener("error", finish);
      video.removeEventListener("timeupdate", cutoff);
      document.removeEventListener("pointerup", interact, true);
      document.removeEventListener("keydown", interact, true);
    };
  }, [cue.clip, cue.serial]);
  return <div className={"relative overflow-hidden rounded-xl bg-[#faf6f0] " + className}>
    <video style={{ transform: `scale(${zoom})` }} ref={ref} playsInline preload="auto" aria-label="خوخة" className="h-full w-full object-contain rounded-xl bg-[#faf6f0]" />
    {blocked && <button type="button" onClick={() => retry.current()} className="absolute inset-x-1 bottom-1 rounded-lg bg-[#6f4e37] px-2 py-1 text-xs font-bold text-white" aria-label="تشغيل صوت خوخة">اضغط لسماع خوخة</button>}
  </div>;

}
