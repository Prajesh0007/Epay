/** Runs one 3D scene. It lives in a worker, so building it never freezes the page. */
import {
  NeutralToneMapping,
  DirectionalLight,
  Group,
  Mesh,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Material,
  type Texture,
} from "three";
import { card, coin, makers, paidSeal, terminal, vault, type ObjectName } from "./objects";
import { cut, plate, turned, wire } from "./parts";
import { INK, materials, silk, studio, TURN, type CardFace } from "./studio";

export type { CardFace, ObjectName };
export type StageMode = "hero" | "story" | "auth" | "card" | "fan" | "vault" | "object" | "counter";
export type StageLook = {
  night: boolean;
  /** Dunes of silk along the bottom of the scene. */
  silk?: boolean;
  /** On wide canvases, how far right (or left, below zero) of the middle things stand. From -1 to 1. */
  side?: number;
  /** Keep the silk away from this share of the width, where text stands. */
  clear?: number;
  /** One face for "card", several for "fan". */
  cards?: CardFace[];
  /** Which card is in front, or which of `values` applies. */
  pick?: number;
  /** What to show when the mode is "object". */
  object?: ObjectName;
  /** How far the door stands open for each choice in "vault". */
  values?: number[];
  /** The amount on the terminal's screen in "counter". */
  total?: string;
};
export type StageOptions = StageLook & {
  width: number;
  height: number;
  /** Device pixels for each CSS pixel. */
  ratio: number;
  small: boolean;
  still: boolean;
};
export type Stage = {
  /** Settles when the shaders are compiled and the first picture is drawn. */
  ready: Promise<void>;
  resize(width: number, height: number): void;
  /** Where the pointer is, from -1 to 1 across the canvas. */
  point(x: number, y: number): void;
  setVisible(on: boolean): void;
  setProgress(value: number): void;
  setNight(on: boolean): void;
  setCards(faces: CardFace[]): void;
  setPick(index: number): void;
  setTotal(amount: string): void;
  setObject(name: ObjectName): void;
  dispose(): void;
};

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** Slow start and slow finish. */
const ease = (t: number) => t * t * (3 - 2 * t);

/** Half the width and height that must stay in view, whatever the shape of the canvas. */
const ROOM: Record<StageMode, [number, number]> = {
  hero: [2.75, 2.15],
  story: [2.5, 2.1],
  auth: [1.9, 2],
  card: [2.05, 1.4],
  fan: [2.75, 2.05],
  vault: [2.5, 1.75],
  object: [1.35, 1.4],
  counter: [3.3, 1.72],
};
const ZOOM = Math.tan((15 * Math.PI) / 180);

/** Browsers without a usable graphics processor draw 3D on the main processor, which freezes the page. */
function simulated(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  return /swiftshader|llvmpipe|softpipe|basic render/i.test(name);
}

export function mount(canvas: OffscreenCanvas, mode: StageMode, options: StageOptions): Stage {
  const renderer = new WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: "low-power",
    failIfMajorPerformanceCaveat: true,
  });
  if (simulated(renderer.getContext())) {
    renderer.dispose();
    renderer.forceContextLoss();
    throw Error("3D would be too slow here");
  }
  renderer.toneMapping = NeutralToneMapping;
  renderer.setPixelRatio(Math.min(options.ratio, 1.75));
  const scene = new Scene();
  const camera = new PerspectiveCamera(30, 1, 0.1, 60);
  const lights = studio(renderer);
  scene.environment = lights.texture;
  const lamp = new DirectionalLight("#ffffff", 1.4);
  lamp.position.set(-3, 6, 5);
  // Soft shadows, so things rest on each other instead of floating in front of one another.
  renderer.shadowMap.enabled = true;
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(1024, 1024);
  lamp.shadow.radius = 5;
  lamp.shadow.bias = -0.0004;
  lamp.shadow.normalBias = 0.025;
  Object.assign(lamp.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 18 });
  scene.add(lamp);
  const world = new Group();
  scene.add(world);
  const paint = materials();
  const dunes = options.silk ? silk(options.small ? 90 : 150) : null;
  if (dunes) scene.add(dunes);

  const pointer = new Vector2();
  const eased = new Vector2();
  let progress = 0;
  let shown = 0;
  let night = options.night ? 1 : 0;
  let nightNow = night;
  let pick = options.pick ?? 0;
  let turn = 0;
  let spin = 0;
  let time = 0;
  let pull = 1;
  let still = options.still;
  const float = (pace = 0.7, size = 0.05) => Math.sin(time * pace) * size;

  // --- What stands on the stage, and how it moves

  let arrange = () => {};
  let printCard = (_: CardFace) => {};
  let setTotal = (_: string) => {};
  let show = (_: ObjectName) => {};
  const faces = options.cards?.length ? options.cards : [{ brand: "RuPay", number: "4829 1036 7750 2499" }];

  const ball = new SphereGeometry(1, 56, 36);
  /** Balls that drift around the main thing, each at its own pace. */
  function balls(list: [material: Material, r: number, x: number, y: number, z: number][]) {
    const set = list.map(([material, r, x, y, z]) => {
      const one = new Mesh(ball, material);
      one.scale.setScalar(r);
      one.castShadow = true;
      world.add(one);
      return { one, x, y, z };
    });
    return (spread = 1) =>
      set.forEach(({ one, x, y, z }, i) =>
        one.position.set(
          x * spread + Math.sin(time * 0.31 + i * 2) * 0.07 + eased.x * z * 0.07,
          y * spread + Math.sin(time * 0.6 + i * 1.7) * 0.1 - eased.y * z * 0.05,
          z,
        ),
      );
  }
  function orbit(rx: number, ry: number) {
    const line = new Mesh(
      wire(
        Array.from({ length: 24 }, (_, i) => [Math.cos((i / 24) * TURN) * rx, Math.sin((i / 24) * TURN) * ry, 0]),
        0.009,
        true,
        180,
      ),
      paint.mist,
    );
    world.add(line);
    return line;
  }

  if (mode === "hero") {
    const stack = new Group();
    world.add(stack);
    const front = card(paint, faces[0]);
    const pane = card(paint, faces[1] ?? faces[0], true);
    const rear = card(paint, faces[2] ?? { ...faces[0], color: INK.night });
    stack.add(rear.group, pane.group, front.group);
    const drift = balls([
      [paint.steel, 0.32, 2.05, 1.42, 0.5],
      [paint.cobalt, 0.4, 2.05, -1.2, 0.9],
      [paint.steel, 0.14, -2.15, -0.72, 0.8],
    ]);
    const ring = orbit(2.75, 1.5);
    const outer = orbit(3.05, 1.95);
    printCard = front.print;
    arrange = () => {
      // The cards slide out of one another once, when the page opens.
      const out = still ? 1 : ease(clamp((time - 0.15) / 1.7));
      stack.rotation.set(-0.5 + eased.y * 0.16, -0.42 + eased.x * 0.28 + (1 - out) * -0.9, 0.36);
      stack.position.y = 0.08 + float();
      front.group.position.set(-0.1, 0.34 * out, 0.62 * out);
      pane.group.position.set(0.18 * out, -0.02, 0);
      rear.group.position.set(0.46 * out, -0.36 * out, -0.62 * out);
      ring.rotation.set(0.5, 0.2 + eased.x * 0.08, 0.5 + time * 0.02);
      outer.rotation.set(0.45, 0.1 + eased.x * 0.05, 0.42 - time * 0.015);
      drift(0.55 + 0.45 * out);
    };
  } else if (mode === "auth") {
    const lock = makers.padlock(paint);
    lock.group.scale.setScalar(1.2);
    const pay = card(paint, faces[0]);
    pay.group.scale.setScalar(0.62);
    world.add(lock.group, pay.group);
    const drift = balls([
      [paint.steel, 0.27, 1.42, 1.25, 0.2],
      [paint.white, 0.17, -1.5, 1.0, 0.4],
      [paint.cobalt, 0.13, 1.5, -0.7, 0.9],
    ]);
    const ring = orbit(1.9, 1.1);
    arrange = () => {
      const near = still ? 1 : ease(clamp(time / 1.6));
      lock.group.position.y = 0.18 + float();
      lock.group.rotation.set(0.06 + eased.y * 0.25, -0.42 + eased.x * 0.45, 0);
      // The card slides in behind the lock that protects it.
      pay.group.position.set(mix(-2.4, -0.5, near), mix(-0.9, -0.62, near) + float(0.9), -0.62);
      pay.group.rotation.set(-0.12 + eased.y * 0.2, 0.24 + eased.x * 0.3, 0.16);
      ring.rotation.set(1.12, 0, 0.3 + time * 0.02);
      drift();
    };
  } else if (mode === "story") {
    const till = terminal(paint);
    const pay = card(paint, faces[0]);
    const jar = new Group();
    const wall = new Mesh(
      turned([[0, -0.92], [0.6, -0.92], [0.72, -0.8], [0.74, 0.5], [0.66, 0.72], [0.66, 0.86], [0.74, 0.9]], 64),
      paint.glass,
    );
    wall.renderOrder = 4;
    const lip = new Mesh(turned([[0.66, 0.84], [0.76, 0.86], [0.78, 0.93], [0.7, 0.96], [0.66, 0.92]], 64), paint.white);
    jar.add(wall, lip);
    const coins = [paint.cobalt, paint.white, paint.mist, paint.cobalt, paint.coral].map((m) => coin(paint, "₹", 0.4, m));
    world.add(till.group, pay.group, jar, ...coins);
    const drift = balls([
      [paint.steel, 0.22, -2.1, 1.35, -0.6],
      [paint.white, 0.14, 2.05, 1.2, 0.2],
    ]);
    const from = new Vector3();
    const to = new Vector3();
    arrange = () => {
      // Tap, capture, refund, settle.
      const s = shown * 3;
      const lift = ease(clamp(s));
      const back = ease(clamp(s - 1));
      const close = ease(clamp(s - 2));
      till.group.scale.setScalar(mix(1.05, 0.78, lift));
      till.group.position.set(mix(0.25, -1.15, lift), mix(-0.25, -0.05, lift) + float(0.6, 0.03), mix(0, -0.9, lift));
      till.group.rotation.set(-0.42 + eased.y * 0.12, mix(-0.42, 0.42, lift) + eased.x * 0.2, mix(0.08, -0.05, lift));
      const tap = (1 - lift) * Math.max(0, Math.sin(time * 1.5)) * 0.16;
      pay.group.scale.setScalar(mix(0.68, 0.6, lift));
      pay.group.position.set(mix(-0.75, -0.85, lift) + tap, mix(0.95, 1.28, lift) - tap * 0.6 + float(), mix(1.25, 0.4, lift));
      pay.group.rotation.set(mix(-0.6, -0.3, lift) + eased.y * 0.2, mix(0.35, 0.3, lift) + eased.x * 0.3, mix(0.3, 0.12, lift));
      const open = lift * (1 - close);
      jar.scale.setScalar(Math.max(0.001, open));
      jar.position.set(1.05, -0.68, 0.7);
      coins.forEach((c, i) => {
        // Coins leave the card one after another, drop into the jar, and later stand in one stack.
        const go = ease(clamp(lift * 1.9 - i * 0.18));
        from.copy(pay.group.position);
        to.set(1.05 + Math.sin(i * 2.4) * 0.16, -1.36 + i * 0.25, 0.7 + Math.cos(i * 1.9) * 0.14);
        c.position.lerpVectors(from, to, go);
        c.position.y += Math.sin(go * Math.PI) * 1.05;
        c.rotation.set(mix(time + i, -Math.PI / 2 + Math.sin(i * 3) * 0.24, go), mix(0.4, Math.cos(i * 2) * 0.2, go), 0);
        let size = go;
        if (i === 4) {
          c.position.lerp(from, back);
          c.position.y += Math.sin(back * Math.PI) * 0.8;
          c.rotation.x += back * 5;
          size *= 1 - clamp(back * 6 - 5);
        }
        to.set(0.85, -1.3 + i * 0.235, 1.2);
        c.position.lerp(to, close);
        c.rotation.x = mix(c.rotation.x, -Math.PI / 2, close);
        c.rotation.y *= 1 - close;
        c.scale.setScalar(Math.max(0.001, size * mix(1, 1.55, close)));
      });
      drift();
    };
  } else if (mode === "card") {
    const pay = card(paint, faces[0]);
    world.add(pay.group);
    printCard = (face) => {
      pay.print(face);
      spin += TURN;
    };
    // After payment a seal lands on the card.
    const seal = paidSeal(paint);
    world.add(seal);
    arrange = () => {
      const paid = ease(clamp(shown));
      pay.group.position.set(0, float() - paid * 0.1, -paid * 0.5);
      pay.group.rotation.set(-0.1 + eased.y * 0.28 - paid * 0.3, eased.x * 0.5 - 0.18 + turn, 0.03);
      seal.scale.setScalar(Math.max(0.001, paid));
      seal.position.set(0, 0.05 + float(1), mix(3, 0.62, paid));
      seal.rotation.set(eased.y * 0.25, (1 - paid) * 5 + eased.x * 0.4, 0);
    };
  } else if (mode === "fan") {
    const fan = faces.map((face) => {
      const { group } = card(paint, face);
      world.add(group);
      return group;
    });
    const from = fan.map((_, i) => ({ order: i }));
    arrange = () => {
      fan.forEach((c, i) => {
        // Distance behind the chosen card, eased so cards slide past each other.
        const goal = (i - pick + fan.length) % fan.length;
        from[i].order += (goal - from[i].order) * pull;
        const o = from[i].order;
        const front = clamp(1 - o);
        c.position.set(mix(o * 0.3 - 0.1, -0.25, front), mix(o * 0.42 - 0.28, -0.45 + float(), front), mix(-o * 0.62, 0.85, front));
        c.rotation.set(-0.24 + eased.y * 0.2, -0.36 + eased.x * 0.36 + front * 0.16, mix(0.05 + o * 0.075, 0.03, front));
      });
    };
  } else if (mode === "vault") {
    const safe = vault(paint);
    world.add(safe.group);
    let door = 0;
    arrange = () => {
      door += ((options.values?.[pick] ?? 0) - door) * pull * 0.5;
      safe.set(door);
      safe.group.position.set(-0.55, 0.12 + float(0.6, 0.03), 0);
      safe.group.rotation.set(0.1 + eased.y * 0.12, -0.26 + eased.x * 0.24, 0);
    };
  } else if (mode === "counter") {
    // A shop counter: a card is tapped, the receipt prints and a coin lands. Then it starts again.
    const top = new Mesh(cut(plate(5.9, 2.5, 0.7), 0.16, 0.05).rotateX(-Math.PI / 2), paint.white);
    top.position.y = -1.36;
    top.receiveShadow = true;
    const till = terminal(paint);
    till.group.scale.setScalar(0.76);
    till.group.position.set(0.1, -0.25, -0.15);
    till.group.rotation.set(-0.3, -0.12, 0);
    const phone = makers.phone(paint);
    phone.group.scale.setScalar(0.68);
    phone.group.position.set(-2.38, -0.42, 0.05);
    phone.group.rotation.set(-0.14, 0.4, 0);
    const pay = card(paint, faces[0]);
    pay.group.scale.setScalar(0.47);
    world.add(top, till.group, phone.group, pay.group);
    const pile = (x: number, z: number, count: number) =>
      Array.from({ length: count }, (_, i) => {
        const one = coin(paint, "₹", 0.42, [paint.cobalt, paint.white, paint.mist][i % 3]);
        one.rotation.x = -Math.PI / 2;
        one.position.set(x + Math.sin(i * 2.3) * 0.03, -1.18 + i * 0.122, z);
        world.add(one);
        return one;
      });
    pile(2.3, -0.2, 4);
    const falling = pile(1.42, 0.2, 7)[6];
    const rest = falling.position.y;
    const drift = balls([
      [paint.steel, 0.2, 2.5, 0.8, -0.5],
      [paint.cobalt, 0.13, -2.95, 0.95, -0.3],
    ]);
    setTotal = (amount) => till.show("Received", amount);
    setTotal(options.total ?? "₹0.00");
    arrange = () => {
      const t = time % 7;
      const span = (from: number, long: number) => ease(clamp((t - from) / long));
      const reset = span(6, 0.9);
      const near = span(0.2, 1) * (1 - span(1.7, 1.2));
      pay.group.position.set(mix(-0.9, -0.12, near), mix(0.86, 0.5, near) + float(0.9, 0.03), mix(0.75, 0.62, near));
      pay.group.rotation.set(mix(-0.3, -0.5, near) + eased.y * 0.12, mix(0.42, 0.06, near) + eased.x * 0.16, mix(0.24, 0.06, near));
      till.print(span(1.5, 1.2) * (1 - reset));
      const landed = clamp((t - 2.7) / 0.6) ** 2 * (1 - reset);
      falling.position.y = mix(rest + 1.35, rest, landed) + (1 - landed) * float(1.6, 0.05);
      falling.rotation.set(mix(-0.2, -Math.PI / 2, landed), (1 - landed) * time * 1.4, 0);
      phone.move?.(time);
      drift();
      world.rotation.set(0.2 + eased.y * 0.05, -0.24 + eased.x * 0.14, 0);
    };
  } else {
    const holder = new Group();
    world.add(holder);
    let name = options.object ?? "terminal";
    let thing = makers[name](paint);
    let since = 0;
    holder.add(thing.group);
    show = (next) => {
      if (next === name) return;
      name = next;
      const old = thing.group;
      holder.remove(old);
      old.traverse((item) => item instanceof Mesh && item.geometry.dispose());
      thing = makers[next](paint);
      holder.add(thing.group);
      since = time;
    };
    arrange = () => {
      thing.move?.(time);
      const arrive = still ? 1 : ease(clamp((time - since) / 1.1));
      holder.position.y = float();
      holder.scale.setScalar(mix(0.6, 1, arrive));
      holder.rotation.set(0.1 + eased.y * 0.35, eased.x * 0.6 + Math.sin(time * 0.45) * 0.4 + (1 - arrive) * 2.4, 0);
    };
  }

  // --- The loop

  let frame = 0;
  let visible = true;
  let alive = true;
  let compiled = false;
  let last = performance.now();
  let pace = 16;
  let sharp = true;

  /** Slow devices get fewer pixels first, and then a still picture. */
  function adapt(gap: number) {
    pace += (Math.min(gap, 250) - pace) * 0.06;
    if (pace < 48) return;
    pace = 16;
    if (sharp) renderer.setPixelRatio(Math.min(1, renderer.getPixelRatio() * 0.6));
    else {
      still = true;
      time = Math.max(time, 4);
    }
    sharp = false;
  }

  function theme(value: number) {
    renderer.toneMappingExposure = mix(1.05, 0.9, value);
    scene.environmentIntensity = mix(0.76, 0.56, value);
    lamp.intensity = mix(2.3, 1.7, value);
    if (dunes) dunes.material.uniforms.night.value = value;
  }

  function draw(now: number) {
    frame = 0;
    if (!alive) return;
    const step = Math.min(0.05, (now - last) / 1000);
    if (!still) adapt(now - last);
    last = now;
    pull = still ? 1 : 1 - Math.exp(-step * 5);
    if (!still) time += step;
    eased.lerp(pointer, pull);
    shown += (progress - shown) * pull;
    nightNow += (night - nightNow) * pull;
    turn += (spin - turn) * pull;
    theme(nightNow);
    if (dunes) dunes.material.uniforms.time.value = time + 20;
    arrange();
    renderer.render(scene, camera);
    if (visible && !still) frame = requestAnimationFrame(draw);
  }
  function wake() {
    if (frame || !alive || !compiled) return;
    last = performance.now();
    frame = requestAnimationFrame(draw);
  }

  function resize(width: number, height: number) {
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    const [w, h] = ROOM[mode];
    const wide = camera.aspect > 1.05 && !options.small;
    // Text shares wide canvases, so only part of the width belongs to the scene.
    const share = wide && options.side ? 0.56 : 1;
    const far = Math.max(h / ZOOM, w / (ZOOM * camera.aspect * share));
    camera.position.set(0, 0, far);
    camera.lookAt(0, 0, 0);
    // Shifting the picture, instead of the things in it, keeps them free of wide-angle distortion.
    const shift = wide ? ((options.side ?? 0) * width) / 2 : 0;
    camera.setViewOffset(width, height, -shift, 0, width, height);
    if (dunes) {
      const { size, from } = dunes.material.uniforms;
      size.value.set(width * renderer.getPixelRatio(), height * renderer.getPixelRatio());
      from.value = wide ? (options.clear ?? 0) : 0;
      dunes.position.set(0, -h * 0.86, far - 8.4);
      dunes.scale.x = Math.max(1, camera.aspect * 0.62);
    }
    wake();
  }
  resize(options.width, options.height);
  theme(nightNow);
  if (still) time = 4;
  arrange();
  // Compiling in the background keeps the page responsive while it loads.
  const ready = renderer.compileAsync(scene, camera).then(() => {
    if (!alive) return;
    compiled = true;
    draw(performance.now());
  });

  let current = JSON.stringify(faces);
  return {
    ready,
    resize,
    point(x, y) {
      pointer.set(Math.max(-1.4, Math.min(1.4, x)), Math.max(-1.4, Math.min(1.4, y)));
    },
    setVisible(on) {
      visible = on;
      if (on) wake();
    },
    setProgress(value) {
      progress = clamp(value);
      wake();
    },
    setNight(on) {
      night = on ? 1 : 0;
      wake();
    },
    setCards(next) {
      const text = JSON.stringify(next);
      if (text === current || !next.length) return;
      current = text;
      printCard(next[0]);
      wake();
    },
    setPick(index) {
      pick = index;
      wake();
    },
    setTotal(amount) {
      setTotal(amount);
      wake();
    },
    setObject(name) {
      show(name);
      wake();
    },
    dispose() {
      alive = false;
      cancelAnimationFrame(frame);
      const used = new Set<Material>(Object.values(paint));
      scene.traverse((item) => {
        if (!(item instanceof Mesh)) return;
        item.geometry.dispose();
        for (const m of [item.material].flat()) used.add(m);
      });
      for (const m of used) {
        for (const value of Object.values(m)) if ((value as Texture | null)?.isTexture) (value as Texture).dispose();
        m.dispose();
      }
      lights.dispose();
      renderer.dispose();
      // Browsers allow only a few live contexts, so give this one back at once.
      renderer.forceContextLoss();
    },
  };
}
