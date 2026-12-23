/** Owns every 3D scene on the page. Each message names a scene and one of its methods. */
import { mount, type Stage, type StageMode, type StageOptions } from "./engine";

/** A font file, and the characters it holds. */
export type Typeface = { family: string; url: string; weight: string; range: string };
export type Start = { canvas: OffscreenCanvas; mode: StageMode; options: StageOptions; fonts: Typeface[] };
type Call = { [K in Exclude<keyof Stage, "ready">]: { call: K; args: Parameters<Stage[K]> } }[Exclude<keyof Stage, "ready">];
export type ToWorker = { id: number } & (Call | { call: "mount"; args: [Start] });
export type FromWorker = { id: number; ready: boolean };

const stages = new Map<number, Stage>();
let ready: Promise<unknown> | undefined;

/** Cards and coins are drawn once, so the typefaces have to be ready first. */
function typefaces(list: Typeface[]) {
  const { fonts } = self as unknown as { fonts: FontFaceSet };
  return Promise.all(
    list.map(({ family, url, weight, range }) => {
      const face = new FontFace(family, `url(${url})`, { weight, unicodeRange: range });
      fonts.add(face);
      return face.load().catch(() => null);
    }),
  );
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
  const [{ canvas, mode, options, fonts }] = message.args;
  await (ready ??= typefaces(fonts));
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
