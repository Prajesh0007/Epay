import text from "@fontsource-variable/mona-sans/files/mona-sans-latin-standard-normal.woff2?url";
import signs from "@fontsource-variable/mona-sans/files/mona-sans-latin-ext-wght-normal.woff2?url";
import { useEffect, useRef, useState } from "react";
import { useTheme } from "../lib/theme";
import type { StageLook, StageMode } from "./engine";
import type { FromWorker, ToWorker, Typeface } from "./worker";

let worker: Worker | undefined;
let count = 0;
type Message = ToWorker extends infer M ? (M extends { id: number } ? Omit<M, "id"> : never) : never;

const FONTS: Typeface[] = [
  { family: "Mona Sans Variable", url: text, weight: "200 900", range: "U+0-20A8, U+20AC, U+2122, U+2212" },
  // The rupee sign is in the extended file.
  { family: "Mona Sans Variable", url: signs, weight: "200 900", range: "U+20B9" },
];

/** All scenes on the page share one worker. It is started with the first scene. */
function connect(answer: (ready: boolean) => void) {
  const shared = (worker ??= new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }));
  const id = ++count;
  const hear = (event: MessageEvent<FromWorker>) => event.data.id === id && answer(event.data.ready);
  const fail = () => answer(false);
  shared.addEventListener("message", hear);
  shared.addEventListener("error", fail);
  return {
    send: (message: Message, move: Transferable[] = []) => shared.postMessage({ id, ...message }, move),
    close() {
      shared.postMessage({ id, call: "dispose", args: [] } satisfies ToWorker);
      shared.removeEventListener("message", hear);
      shared.removeEventListener("error", fail);
    },
  };
}

/** A still drawing of the same card, balls and dunes, shown while 3D loads or when it is unavailable. */
export function Sketch() {
  return (
    <svg className="sketch" viewBox="-120 -90 240 180" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <ellipse className="orbit" rx="104" ry="46" transform="rotate(-14)" />
      <g transform="rotate(-14) skewX(-10)">
        <rect className="c3" x="-46" y="-24" width="104" height="64" rx="8" />
        <rect className="c2" x="-52" y="-32" width="104" height="64" rx="8" />
        <rect className="c1" x="-60" y="-42" width="104" height="64" rx="8" />
      </g>
      <circle className="c1" cx="82" cy="40" r="13" />
      <circle className="c4" cx="-78" cy="-46" r="7" />
      <circle className="c5" cx="76" cy="-50" r="10" />
    </svg>
  );
}

export default function Stage({
  mode,
  progress = 0,
  className = "",
  ...look
}: Omit<StageLook, "night"> & { mode: StageMode; progress?: number; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<ReturnType<typeof connect> | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "flat">("loading");
  const { night } = useTheme();
  useEffect(() => {
    // Without a graphics processor, blurring glass is as slow as 3D, so both are switched off.
    if (state === "flat") document.documentElement.dataset.plain = "";
  }, [state]);
  const { cards, pick = 0, values, object } = look;
  const latest = useRef({ night, progress, ...look });
  latest.current = { night, progress, ...look };

  useEffect(() => {
    const surface = canvas.current;
    const frame = box.current;
    if (!surface || !frame) return;
    if (typeof Worker === "undefined" || !surface.transferControlToOffscreen) return setState("flat");
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function start(from: HTMLCanvasElement) {
      const { width, height } = frame!.getBoundingClientRect();
      const { progress, ...now } = latest.current;
      const options = { width, height, ratio: window.devicePixelRatio || 1, small: window.innerWidth < 700, still, ...now };
      const link = connect((ready) => setState(ready ? "ready" : "flat"));
      const target = from.transferControlToOffscreen();
      const fonts = FONTS.map((f) => ({ ...f, url: new URL(f.url, location.href).href }));
      link.send({ call: "mount", args: [{ canvas: target, mode, options, fonts }] }, [target]);
      link.send({ call: "setProgress", args: [progress] });
      sized.observe(frame!);
      return link;
    }
    // Scenes further down the page wait until the reader gets close to them.
    const near = new IntersectionObserver(
      (entries) => {
        const on = entries[entries.length - 1].isIntersecting;
        if (on) engine.current ??= start(surface);
        engine.current?.send({ call: "setVisible", args: [on] });
      },
      { rootMargin: "300px" },
    );
    const sized = new ResizeObserver(() => {
      const { width, height } = frame.getBoundingClientRect();
      engine.current?.send({ call: "resize", args: [width, height] });
    });
    const move = (event: PointerEvent) => {
      if (!engine.current) return;
      const at = frame.getBoundingClientRect();
      const x = ((event.clientX - at.left) / at.width) * 2 - 1;
      const y = ((event.clientY - at.top) / at.height) * 2 - 1;
      engine.current.send({ call: "point", args: [x, y] });
    };
    near.observe(frame);
    if (!still) window.addEventListener("pointermove", move, { passive: true });
    return () => {
      near.disconnect();
      sized.disconnect();
      window.removeEventListener("pointermove", move);
      engine.current?.close();
      engine.current = null;
    };
  }, [mode]);
  useEffect(() => engine.current?.send({ call: "setProgress", args: [progress] }), [progress]);
  useEffect(() => engine.current?.send({ call: "setNight", args: [night] }), [night]);
  useEffect(() => engine.current?.send({ call: "setPick", args: [pick] }), [pick]);
  useEffect(() => {
    if (object) engine.current?.send({ call: "setObject", args: [object] });
  }, [object]);
  useEffect(() => {
    if (cards) engine.current?.send({ call: "setCards", args: [cards] });
  }, [cards]);
  useEffect(() => {
    if (values && mode === "skyline") engine.current?.send({ call: "setValues", args: [values] });
  }, [values, mode]);

  return (
    <div ref={box} className={`stage ${className}`} data-state={state} aria-hidden="true">
      {state !== "ready" && <Sketch />}
      {state !== "flat" && <canvas key={mode} ref={canvas} />}
    </div>
  );
}
