/** Owns every 3D scene on the page. Each message names a scene and one of its methods. */
import { mount, type Stage, type StageMode, type StageOptions } from "./engine";

export type Start = { canvas: OffscreenCanvas; mode: StageMode; options: StageOptions; font: string };
type Call = { [K in Exclude<keyof Stage, "ready">]: { call: K; args: Parameters<Stage[K]> } }[Exclude<keyof Stage, "ready">];
export type ToWorker = { id: number } & (Call | { call: "mount"; args: [Start] });
export type FromWorker = { id: number; ready: boolean };

const stages = new Map<number, Stage>();
let font: Promise<unknown> | undefined;

/** The card is drawn once, so the typeface has to be ready first. */
function typeface(url: string) {
  const face = new FontFace("Anek Latin Variable", `url(${url})`, { weight: "100 800" });
  (self as unknown as { fonts: FontFaceSet }).fonts.add(face);
  return face.load().catch(() => null);
}

async function handle(message: ToWorker) {
  const { id } = message;
  if (message.call !== "mount") {
    const stage = stages.get(id);
    (stage?.[message.call] as ((...args: unknown[]) => void) | undefined)?.(...message.args);
    if (message.call === "dispose") stages.delete(id);
    return;
  }
  const answer = (ready: boolean) => self.postMessage({ id, ready } satisfies FromWorker);
  const [{ canvas, mode, options, font: url }] = message.args;
  await (font ??= typeface(url));
  try {
    const stage = mount(canvas, mode, options);
    stages.set(id, stage);
    stage.ready.then(
      () => answer(true),
      () => answer(false),
    );
  } catch {
    answer(false);
  }
}

// Messages wait for the ones before them, so a scene is never changed before it exists.
let queue = Promise.resolve();
self.onmessage = (event: MessageEvent<ToWorker>) => {
  queue = queue.then(() => handle(event.data)).catch(console.error);
};
