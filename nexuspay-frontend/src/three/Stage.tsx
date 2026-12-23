import font from "@fontsource-variable/anek-latin/files/anek-latin-latin-wdth-normal.woff2?url";
import { useEffect, useRef, useState } from "react";
import { useTheme } from "../lib/theme";
import type { CardFace, StageMode } from "./engine";
import type { FromWorker, ToWorker } from "./worker";

let worker: Worker | undefined;
let count = 0;
type Message = ToWorker extends infer M ? (M extends { id: number } ? Omit<M, "id"> : never) : never;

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

/** The same engraved ribbon as a flat drawing, shown while 3D loads or when it is unavailable. */
export function Engraving() {
  return (
    <svg className="engraving" viewBox="-200 -130 400 260" aria-hidden="true">
      {Array.from({ length: 26 }, (_, k) => {
        let d = "";
        for (let i = 0; i <= 160; i++) {
          const a = (i / 160) * Math.PI * 2;
          const r = 1 + 0.2 * Math.cos(9 * a + (k / 26) * 18.85);
          const phase = (k / 26) * Math.PI * 2 + 2 * a;
          const x = 130 * Math.cos(a) + 24 * r * Math.cos(phase);
          const y = 48 * Math.sin(2 * a) + 24 * r * Math.sin(phase);
          d += (i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
        }
        return <path key={k} d={d} />;
      })}
    </svg>
  );
}

export default function Stage({
  mode,
  progress = 0,
  card,
  symbol,
  className = "",
}: {
  mode: StageMode;
  progress?: number;
  card?: CardFace;
  /** The mark struck into the coin when the mode is "token". */
  symbol?: string;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<ReturnType<typeof connect> | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "flat">("loading");
  const { uv } = useTheme();
  const latest = useRef({ uv, card, progress, symbol });
  latest.current = { uv, card, progress, symbol };

  useEffect(() => {
    const surface = canvas.current;
    const frame = box.current;
    if (!surface || !frame) return;
    if (typeof Worker === "undefined" || !surface.transferControlToOffscreen) return setState("flat");
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    function start(from: HTMLCanvasElement) {
      const { width, height } = frame!.getBoundingClientRect();
      const { progress, ...look } = latest.current;
      const options = { width, height, ratio: window.devicePixelRatio || 1, small: window.innerWidth < 700, still, ...look };
      const link = connect((ready) => setState(ready ? "ready" : "flat"));
      const target = from.transferControlToOffscreen();
      link.send({ call: "mount", args: [{ canvas: target, mode, options, font: new URL(font, location.href).href }] }, [target]);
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
  useEffect(() => engine.current?.send({ call: "setUv", args: [uv] }), [uv]);
  useEffect(() => {
    if (card) engine.current?.send({ call: "setCard", args: [card] });
  }, [card]);

  return (
    <div ref={box} className={`stage ${className}`} data-state={state} aria-hidden="true">
      {state !== "ready" && <Engraving />}
      {state !== "flat" && <canvas key={mode} ref={canvas} />}
    </div>
  );
}
