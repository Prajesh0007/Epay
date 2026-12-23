/**
 * One small WebGL scene used across the product: a payment card, a ribbon of
 * engraved lines like those on a banknote, and coins that travel along it.
 * It runs in a worker, so building it never freezes the page.
 */
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  LineSegments,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NormalBlending,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  Shape,
  ShapeGeometry,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

export type StageMode = "hero" | "story" | "auth" | "card" | "coins" | "token";
export type CardFace = { brand: string; number: string; color?: string };
export type StageOptions = {
  width: number;
  height: number;
  /** Device pixels for each CSS pixel. */
  ratio: number;
  small: boolean;
  still: boolean;
  uv: boolean;
  card?: CardFace;
  symbol?: string;
};
export type Stage = {
  /** Settles when the shaders are compiled and the first picture is drawn. */
  ready: Promise<void>;
  resize(width: number, height: number): void;
  /** Where the pointer is, from -1 to 1 across the canvas. */
  point(x: number, y: number): void;
  setVisible(on: boolean): void;
  setProgress(value: number): void;
  setUv(on: boolean): void;
  setCard(face: CardFace): void;
  dispose(): void;
};

const W = 3.4;
const H = 2.14;
const COINS = ["₹", "$", "€", "£", "₹"];
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** The closed path that the ribbon and the coins share. */
function path(a: number, out: Vector3) {
  return out.set(3.5 * Math.cos(a), 1.15 * Math.sin(2 * a), 1.7 * Math.sin(a));
}

function plate(width: number, height: number, r: number) {
  const s = new Shape();
  const x = width / 2;
  const y = height / 2;
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  s.lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

function drawing(width: number, height: number, draw: (c: OffscreenCanvasRenderingContext2D) => void) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  if (!context) throw Error("Canvas is not available");
  draw(context);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** A guilloche rosette, the interlaced curve that printers use against forgery. */
function rosette(c: OffscreenCanvasRenderingContext2D, x: number, y: number, size: number, petals: number, rings: number) {
  for (let k = 0; k < rings; k++) {
    c.beginPath();
    for (let i = 0; i <= 360; i++) {
      const a = (i / 360) * Math.PI * 2;
      const r = size * (0.62 + 0.3 * Math.cos(petals * a + (k / rings) * Math.PI * 2) * Math.sin((petals / 2) * a));
      const px = x + Math.cos(a) * r * (0.5 + k / rings / 2);
      const py = y + Math.sin(a) * r * (0.5 + k / rings / 2);
      if (i) c.lineTo(px, py);
      else c.moveTo(px, py);
    }
    c.stroke();
  }
}

const FONT = '"Anek Latin Variable", "Anek Latin", system-ui, sans-serif';

function front({ brand, number, color = "#0b4a40" }: CardFace) {
  return drawing(1360, 856, (c) => {
    const base = new Color(color);
    // Light brand colors are darkened so the white print stays readable.
    const tone = base.getHSL({ h: 0, s: 0, l: 0 });
    base.setHSL(tone.h, tone.s, Math.min(tone.l, 0.32));
    const deep = base.clone().multiplyScalar(0.42);
    const glow = c.createLinearGradient(0, 0, 1360, 856);
    glow.addColorStop(0, "#" + base.getHexString());
    glow.addColorStop(1, "#" + deep.getHexString());
    c.fillStyle = glow;
    c.fillRect(0, 0, 1360, 856);
    c.lineWidth = 1.3;
    c.strokeStyle = "rgba(255, 226, 158, 0.34)";
    rosette(c, 1040, 420, 470, 12, 26);
    c.strokeStyle = "rgba(190, 255, 235, 0.2)";
    rosette(c, 190, 900, 420, 8, 18);
    c.fillStyle = "#f7fbf6";
    c.textBaseline = "alphabetic";
    c.font = `700 76px ${FONT}`;
    c.fillText("NexusPay", 82, 146);
    // Contact plate
    c.fillStyle = "#f2c25a";
    c.beginPath();
    c.roundRect(84, 268, 160, 122, 22);
    c.fill();
    c.strokeStyle = "rgba(60, 40, 0, 0.55)";
    c.lineWidth = 3;
    c.beginPath();
    for (const y of [309, 350]) {
      c.moveTo(84, y);
      c.lineTo(136, y);
      c.moveTo(192, y);
      c.lineTo(244, y);
    }
    c.roundRect(136, 290, 56, 78, 14);
    c.stroke();
    // Digits grow from left to right, like the serial number on a rupee note.
    c.fillStyle = "#fffdf2";
    let x = 84;
    [...number].forEach((digit, i) => {
      c.font = `650 ${74 + i * 3.4}px ${FONT}`;
      c.fillText(digit, x, 596);
      x += c.measureText(digit).width + 5;
    });
    c.font = `500 40px ${FONT}`;
    c.fillStyle = "rgba(247, 251, 246, 0.85)";
    c.fillText("Test mode only", 86, 762);
    c.textAlign = "right";
    c.font = `750 62px ${FONT}`;
    c.fillStyle = "#fffdf2";
    c.fillText(brand, 1280, 764);
  });
}

function back() {
  return drawing(1360, 856, (c) => {
    c.fillStyle = "#08332d";
    c.fillRect(0, 0, 1360, 856);
    c.strokeStyle = "rgba(255, 226, 158, 0.22)";
    rosette(c, 680, 560, 620, 16, 24);
    c.fillStyle = "#041a17";
    c.fillRect(0, 96, 1360, 150);
    c.fillStyle = "#eef4ec";
    c.fillRect(84, 330, 840, 104);
    c.fillStyle = "#0a2a28";
    c.font = `600 46px ${FONT}`;
    c.fillText("Simulated money. No real funds move.", 108, 398);
  });
}

function coinFace(symbol: string) {
  return drawing(256, 256, (c) => {
    c.fillStyle = "#e9a92c";
    c.fillRect(0, 0, 256, 256);
    c.strokeStyle = "rgba(92, 52, 0, 0.45)";
    c.lineWidth = 1.4;
    rosette(c, 128, 128, 128, 14, 9);
    c.lineWidth = 6;
    c.beginPath();
    c.arc(128, 128, 112, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = "#e9a92c";
    c.beginPath();
    c.arc(128, 128, 66, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#5a3300";
    c.font = `800 124px ${FONT}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(symbol, 128, 136);
  });
}

const RIBBON_VERTEX = /* glsl */ `
  attribute vec2 place;
  uniform float time;
  uniform float spread;
  uniform vec2 lamp;
  uniform float aspect;
  varying float line;
  varying float light;
  varying float near;
  vec3 curve(float a) { return vec3(3.5 * cos(a), 1.15 * sin(2.0 * a), 1.7 * sin(a)); }
  void main() {
    float a = place.x * 6.2831853;
    vec3 c = curve(a);
    vec3 t = normalize(curve(a + 0.01) - c);
    vec3 n = normalize(cross(t, vec3(0.0, 1.0, 0.25)));
    vec3 b = cross(t, n);
    float phase = place.y * 6.2831853 + a * 2.0 + time * 0.16;
    float weave = 0.2 * cos(9.0 * a + place.y * 18.849556 - time * 0.22);
    float r = (0.68 + weave) * spread;
    vec3 p = c + r * (cos(phase) * n + 0.62 * sin(phase) * b);
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * view;
    line = place.y;
    near = clamp((view.z + 13.0) / 9.0, 0.0, 1.0);
    vec2 d = gl_Position.xy / gl_Position.w - lamp;
    d.x *= aspect;
    light = smoothstep(0.85, 0.0, length(d));
  }
`;
const RIBBON_FRAGMENT = /* glsl */ `
  uniform vec3 ink;
  uniform vec3 gold;
  uniform vec3 thread;
  uniform vec3 glow;
  uniform float uv;
  varying float line;
  varying float light;
  varying float near;
  void main() {
    float band = smoothstep(0.55, 0.9, 0.5 + 0.5 * cos(line * 12.566371));
    vec3 day = mix(ink, gold, band);
    vec3 night = mix(thread, glow, 0.5 + 0.5 * cos(line * 18.849556));
    // Fluorescent fibres show only where the lamp shines.
    vec3 color = mix(mix(day, thread, light * 0.75), night, uv);
    float alpha = mix(0.2 + 0.5 * near, 0.1 + 0.25 * near + 0.65 * light, uv);
    gl_FragColor = vec4(color, alpha);
  }
`;

function ribbon(lines: number, steps: number) {
  const place = new Float32Array(lines * steps * 4);
  let at = 0;
  for (let k = 0; k < lines; k++)
    for (let i = 0; i < steps; i++) {
      place[at++] = i / steps;
      place[at++] = k / lines;
      place[at++] = (i + 1) / steps;
      place[at++] = k / lines;
    }
  const geometry = new BufferGeometry();
  geometry.setAttribute("place", new BufferAttribute(place, 2));
  // Positions are computed on the GPU, but three still needs a vertex count.
  geometry.setAttribute("position", new BufferAttribute(new Float32Array((place.length / 2) * 3), 3));
  const material = new ShaderMaterial({
    vertexShader: RIBBON_VERTEX,
    fragmentShader: RIBBON_FRAGMENT,
    transparent: true,
    depthWrite: false,
    uniforms: {
      time: { value: 0 },
      spread: { value: 1 },
      lamp: { value: new Vector2(0.2, 0.1) },
      aspect: { value: 1 },
      uv: { value: 0 },
      ink: { value: new Color("#0b5c4c") },
      gold: { value: new Color("#d98a00") },
      thread: { value: new Color("#e0307f") },
      glow: { value: new Color("#5fe6df") },
    },
  });
  const mesh = new LineSegments(geometry, material);
  mesh.frustumCulled = false;
  return { mesh, material };
}

/** Browsers without a usable graphics processor draw 3D on the main processor, which freezes the page. */
function simulated(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  return /swiftshader|llvmpipe|softpipe|basic render/i.test(name);
}

export function mount(
  canvas: OffscreenCanvas,
  mode: StageMode,
  options: StageOptions,
): Stage {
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
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.setPixelRatio(Math.min(options.ratio, 1.75));
  const scene = new Scene();
  const camera = new PerspectiveCamera(34, 1, 0.1, 60);
  const generator = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = generator.fromScene(room, 0.04);
  scene.environment = environment.texture;
  const key = new DirectionalLight("#fff4dc", 2.2);
  key.position.set(-3, 5, 6);
  scene.add(key);
  const world = new Group();
  scene.add(world);

  const { small } = options;
  const lines = mode === "card" || mode === "token" ? null : ribbon(small ? 56 : 84, small ? 260 : 380);
  if (lines) world.add(lines.mesh);

  // The card
  const card = new Group();
  const edge = new MeshPhysicalMaterial({ color: "#0a3b34", roughness: 0.35, metalness: 0.4 });
  const body = new ExtrudeGeometry(plate(W, H, 0.17), {
    depth: 0.045,
    bevelEnabled: true,
    bevelSize: 0.012,
    bevelThickness: 0.012,
    bevelSegments: 3,
    curveSegments: 14,
  });
  body.translate(0, 0, -0.0225);
  card.add(new Mesh(body, edge));
  const sheet = new ShapeGeometry(plate(W, H, 0.17), 14);
  const spots = sheet.attributes.position;
  const uvs = sheet.attributes.uv;
  for (let i = 0; i < spots.count; i++) uvs.setXY(i, spots.getX(i) / W + 0.5, spots.getY(i) / H + 0.5);
  const finish = { roughness: 0.38, metalness: 0.12, clearcoat: 1, clearcoatRoughness: 0.12, iridescence: 0.45 };
  const face = new MeshPhysicalMaterial({ ...finish, map: front(options.card ?? { brand: "RuPay", number: "4829 1036 7750 2499" }) });
  const reverse = new MeshPhysicalMaterial({ ...finish, map: back() });
  const top = new Mesh(sheet, face);
  top.position.z = 0.037;
  const under = new Mesh(sheet, reverse);
  under.position.z = -0.037;
  under.rotation.y = Math.PI;
  card.add(top, under);
  if (mode !== "coins" && mode !== "token") world.add(card);

  // Coins
  const disc = new CylinderGeometry(0.42, 0.42, 0.09, 56);
  const rim = new MeshStandardMaterial({ color: "#e2a02a", metalness: 0.95, roughness: 0.28 });
  const struck = mode === "card" ? [] : mode === "token" ? [options.symbol ?? "₹"] : COINS;
  const coins = struck.map((symbol) => {
    const cap = new MeshStandardMaterial({ map: coinFace(symbol), metalness: 0.55, roughness: 0.34 });
    const coin = new Mesh(disc, [rim, cap, cap]);
    world.add(coin);
    return coin;
  });

  const pointer = new Vector2();
  const eased = new Vector2();
  const spot = new Vector3();
  let progress = 0;
  let shown = 0;
  let uv = options.uv ? 1 : 0;
  let uvNow = uv;
  let flip = 0;
  let turn = 0;
  let frame = 0;
  let visible = true;
  let alive = true;
  let last = performance.now();
  let time = 4;
  let still = options.still;
  let compiled = false;
  let pace = 16;
  let sharp = true;

  /** Slow devices get fewer pixels first, and then a still picture. */
  function adapt(gap: number) {
    pace += (Math.min(gap, 250) - pace) * 0.06;
    if (pace < 48) return;
    pace = 16;
    if (sharp) renderer.setPixelRatio(Math.min(1, renderer.getPixelRatio() * 0.6));
    else still = true;
    sharp = false;
  }

  function theme(value: number) {
    renderer.toneMappingExposure = mix(1.05, 0.62, value);
    scene.environmentIntensity = mix(0.85, 0.4, value);
    key.intensity = mix(2.2, 0.7, value);
    if (lines) {
      lines.material.uniforms.uv.value = value;
      lines.material.blending = value > 0.5 ? AdditiveBlending : NormalBlending;
    }
  }

  /** How the scene is arranged for each stage of a payment in the story. */
  function arrange() {
    const float = Math.sin(time * 0.7) * 0.06;
    if (mode === "hero" || mode === "auth") {
      card.position.set(0, float, 0.35);
      card.rotation.set(-0.2 - eased.y * 0.22, -0.42 + eased.x * 0.4, 0.14);
      coins.forEach((coin, i) => {
        path(time * 0.12 + (i / coins.length) * Math.PI * 2, spot);
        coin.position.copy(spot);
        coin.rotation.set(time * 0.5 + i, time * 0.35 + i * 2, 0);
      });
    } else if (mode === "story") {
      const s = shown * 3;
      const paid = clamp(s);
      const returned = clamp(s - 1);
      const settled = clamp(s - 2);
      card.position.set(mix(0, -1.1, paid) - settled * 0.7, float + mix(0, 0.45, settled), mix(0.6, -0.5, paid));
      card.rotation.set(mix(-0.12, -0.3, paid), mix(-0.25, 0.5, paid) + eased.x * 0.25, mix(0.05, 0.12, paid));
      if (lines) lines.material.uniforms.spread.value = mix(1.25, 0.55, settled) - returned * 0.2;
      coins.forEach((coin, i) => {
        const first = i === 0;
        const back = i === 1;
        const size = first ? paid : back ? returned : settled;
        coin.scale.setScalar(Math.max(0.001, size * (first ? 1.5 - settled * 0.4 : 1.1)));
        const out = back ? returned * (1 - settled) : 0;
        coin.position.set(
          mix(first ? 1.45 : 1.6 - out * 3.6, 1.7, settled),
          mix(first ? 0.1 + float : -0.4 - out * 0.9, -1 + i * 0.13, settled),
          mix(1.1, 0.8, settled),
        );
        coin.rotation.set(mix(Math.PI / 2 - 0.25, 0.12, settled), mix(Math.sin(time * 0.6 + i) * 0.4, 0, settled), 0);
      });
    } else if (mode === "coins") {
      coins.forEach((coin, i) => {
        coin.scale.setScalar(2.1);
        coin.position.set(Math.sin(i * 2.1) * 0.09, -0.95 + i * 0.24 + (i === 4 ? 0.45 + float * 2 : 0), 0);
        coin.rotation.set(i === 4 ? 0.5 : 0.02, time * (i === 4 ? 0.5 : 0) + i, i === 4 ? 0.2 : 0);
      });
      world.rotation.set(0.42 + eased.y * 0.1, eased.x * 0.4, 0);
    } else if (mode === "token") {
      coins[0].scale.setScalar(3.1);
      coins[0].position.set(0, float, 0);
      coins[0].rotation.set(Math.PI / 2 - 0.2 + eased.y * 0.3, Math.PI / 2, Math.sin(time * 0.5) * 0.4 + eased.x * 0.5);
    } else {
      card.position.set(0, float, 0);
      card.rotation.set(-0.1 - eased.y * 0.3, eased.x * 0.55 - 0.16 + turn, 0.03);
    }
  }

  function draw(now: number) {
    frame = 0;
    if (!alive) return;
    const step = Math.min(0.05, (now - last) / 1000);
    if (!still) adapt(now - last);
    last = now;
    const pull = still ? 1 : 1 - Math.exp(-step * 5);
    if (!still) time += step;
    eased.lerp(pointer, pull);
    shown += (progress - shown) * pull;
    uvNow += (uv - uvNow) * pull;
    turn += (flip - turn) * pull;
    theme(uvNow);
    if (lines) {
      lines.material.uniforms.time.value = time;
      lines.material.uniforms.lamp.value.set(eased.x, -eased.y);
    }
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
    // Keep the whole arrangement in view on narrow screens.
    const reach = mode === "card" ? 6.6 : mode === "coins" ? 9.5 : mode === "token" ? 5.6 : 11.5;
    camera.position.set(0, mode === "coins" ? 0.2 : 0.35, reach * Math.max(1, 1.12 / camera.aspect));
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    if (mode === "hero") {
      // Beside the headline on wide screens, centered above it on narrow ones.
      const beside = camera.aspect > 1.05;
      world.position.x = beside ? 0.7 : 0;
      world.scale.setScalar(beside ? 0.84 : 1);
    }
    if (lines) lines.material.uniforms.aspect.value = camera.aspect;
    wake();
  }
  resize(options.width, options.height);
  theme(uvNow);
  arrange();
  // Compiling in the background keeps the page responsive while it loads.
  const ready = renderer.compileAsync(scene, camera).then(() => {
    if (!alive) return;
    compiled = true;
    draw(performance.now());
  });

  let current = options.card;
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
    setUv(on) {
      uv = on ? 1 : 0;
      wake();
    },
    setCard(next) {
      if (current && current.brand === next.brand && current.number === next.number && current.color === next.color) return;
      current = next;
      flip += Math.PI * 2;
      const old = face.map;
      face.map = front(next);
      face.needsUpdate = true;
      old?.dispose();
      wake();
    },
    dispose() {
      alive = false;
      cancelAnimationFrame(frame);
      scene.traverse((item) => {
        if (item instanceof Mesh || item instanceof LineSegments) {
          item.geometry.dispose();
          for (const m of [item.material].flat()) {
            m.map?.dispose();
            m.dispose();
          }
        }
      });
      environment.dispose();
      room.dispose();
      generator.dispose();
      renderer.dispose();
      // Browsers allow only a few live contexts, so give this one back at once.
      renderer.forceContextLoss();
    },
  };
}
