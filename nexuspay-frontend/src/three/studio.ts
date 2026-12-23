/** Light, materials and printed pictures. Every 3D scene is made from the few materials defined here. */
import {
  BackSide,
  BoxGeometry,
  CanvasTexture,
  Color,
  CustomBlending,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  OneFactor,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  Vector2,
  type WebGLRenderer,
} from "three";

export type Brush = OffscreenCanvasRenderingContext2D;
export type CardFace = { brand: string; number: string; color?: string; holder?: string };
export const TURN = Math.PI * 2;
const FONT = '"Mona Sans Variable", "Mona Sans", system-ui, sans-serif';

/** White, two cool greys and cobalt. Coral appears only where money goes back or something is wrong. */
export const INK = {
  cobalt: "#2b3df0",
  night: "#12143a",
  white: "#ffffff",
  mist: "#c9cfe6",
  coral: "#f2603a",
};

/** A photo studio: grey walls, bright soft boxes and dark flags, so edges stay crisp and colors stay deep. */
export function studio(renderer: WebGLRenderer) {
  const room = new Scene();
  const box = new BoxGeometry(20, 20, 20);
  // Right, left, ceiling, floor, front, back.
  const walls = ["#8e93a8", "#a4a9bd", "#dfe2ec", "#5d6178", "#7f8499", "#b4b8ca"].map(
    (color) => new MeshBasicMaterial({ color, side: BackSide }),
  );
  room.add(new Mesh(box, walls));
  const pane = new PlaneGeometry(1, 1);
  const lamps: [power: number, w: number, h: number, x: number, y: number, z: number][] = [
    [9, 8, 4, 0, 9, 2],
    [13, 1.1, 10, -8.5, 1, 4],
    [5, 2.4, 6, 8.5, 1, 2],
    [8, 4.4, 0.8, 3, 5.5, 8.5],
    [0.02, 2.2, 12, -4.5, 0, 9.4],
    [0.02, 12, 1.4, 0, -4, 9.2],
    [0.02, 1.4, 9, 9.2, 0, -4],
  ];
  const paints = lamps.map(([power, w, h, x, y, z]) => {
    const paint = new MeshBasicMaterial({ color: new Color("#ffffff").multiplyScalar(power), side: 2 });
    const lamp = new Mesh(pane, paint);
    lamp.scale.set(w, h, 1);
    lamp.position.set(x, y, z);
    lamp.lookAt(0, 0, 0);
    room.add(lamp);
    return paint;
  });
  const generator = new PMREMGenerator(renderer);
  const target = generator.fromScene(room, 0.02);
  generator.dispose();
  for (const item of [box, pane, ...walls, ...paints]) item.dispose();
  return target;
}

/** Draw a picture for a material. Relief maps are data, so they skip color correction. */
export function drawing(width: number, height: number, draw: (c: Brush) => void, data = false) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  if (!context) throw Error("Canvas is not available");
  draw(context);
  const texture = new CanvasTexture(canvas);
  if (!data) texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

const relief = (width: number, height: number, draw: (c: Brush) => void) =>
  drawing(
    width,
    height,
    (c) => {
      c.fillStyle = "#808080";
      c.fillRect(0, 0, width, height);
      draw(c);
    },
    true,
  );

/** The face of a coin: a raised rim, fine rays and the currency sign standing proud. */
export const struck = (mark: string) =>
  relief(1024, 1024, (c) => {
    c.strokeStyle = "#9a9a9a";
    c.lineWidth = 5;
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * TURN;
      c.beginPath();
      c.moveTo(512 + Math.cos(a) * 330, 512 + Math.sin(a) * 330);
      c.lineTo(512 + Math.cos(a) * 418, 512 + Math.sin(a) * 418);
      c.stroke();
    }
    c.strokeStyle = "#ffffff";
    c.lineWidth = 26;
    c.beginPath();
    c.arc(512, 512, 452, 0, TURN);
    c.stroke();
    c.lineWidth = 9;
    c.beginPath();
    c.arc(512, 512, 306, 0, TURN);
    c.stroke();
    c.fillStyle = "#ffffff";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = `760 400px ${FONT}`;
    c.fillText(mark, 512, 536);
  });

export function materials() {
  const satin = (color: string, more = {}) =>
    new MeshPhysicalMaterial({ color, roughness: 0.36, clearcoat: 0.55, clearcoatRoughness: 0.12, ...more });
  return {
    cobalt: satin(INK.cobalt),
    night: satin(INK.night),
    white: satin(INK.white, { roughness: 0.42 }),
    mist: satin(INK.mist),
    coral: satin(INK.coral),
    steel: new MeshStandardMaterial({ color: "#e9ebf4", metalness: 1, roughness: 0.16 }),
    /** The bright plate of a card chip. */
    chip: new MeshPhysicalMaterial({ color: "#eef0f8", metalness: 0.45, roughness: 0.24, clearcoat: 0.6 }),
    /** Tinted see-through plastic, for a card made of ice. */
    ice: new MeshPhysicalMaterial({
      color: "#a9b9ff",
      roughness: 0.12,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
      transparent: true,
      opacity: 0.66,
    }),
    /** Frosted acrylic that really bends the light of whatever stands behind it. */
    frost: new MeshPhysicalMaterial({
      color: "#eef1ff",
      roughness: 0.3,
      transmission: 1,
      thickness: 0.35,
      ior: 1.35,
      clearcoat: 0.6,
      clearcoatRoughness: 0.1,
    }),
    glass: new MeshPhysicalMaterial({
      color: "#dfe5fb",
      roughness: 0.04,
      clearcoat: 1,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      side: 2,
    }),
  };
}
export type Materials = ReturnType<typeof materials>;

const MARK = new Path2D("M0 32 9 4h9l9 14-3 10L14 13 8 32zM16 21 19 11l8 12L33 4h7l-9 28h-8z");
type Layer = "ink" | "relief" | "finish";

/**
 * A payment card is printed in three passes. "ink" is the color, "relief" raises the digits, and
 * "finish" says how glossy each part is: matte all over, with the large mark in clear varnish.
 */
function paintCard({ brand, number, color = INK.cobalt, holder = "Test mode only" }: CardFace, layer: Layer) {
  return (c: Brush) => {
    const base = new Color(color);
    const { l } = base.getHSL({ h: 0, s: 0, l: 0 });
    const pale = l > 0.62;
    const css = (shift: number) => "#" + base.clone().offsetHSL(0, 0, shift).getHexString();
    // In a finish map the green channel is roughness.
    const varnish = "rgb(0, 58, 0)";
    if (layer === "ink") {
      const sheen = c.createLinearGradient(0, 0, 1720, 1082);
      sheen.addColorStop(0, css(pale ? 0 : 0.07));
      sheen.addColorStop(0.55, css(0));
      sheen.addColorStop(1, css(pale ? -0.05 : -0.09));
      c.fillStyle = sheen;
    } else c.fillStyle = layer === "relief" ? "#808080" : "rgb(0, 148, 0)";
    c.fillRect(0, 0, 1720, 1082);
    if (layer !== "relief") {
      // Large discs cross each other, lighter and darker by a breath in ink and glossier in varnish.
      const discs: [x: number, y: number, r: number, light: number][] = [
        [980, 1080, 560, 0.13],
        [1640, 60, 780, -0.2],
        [250, -260, 620, 0.09],
      ];
      for (const [x, y, r, light] of discs) {
        const shade = c.createLinearGradient(x - r, y - r, x + r, y + r);
        const tint = light > 0 && !pale ? "255, 255, 255" : "10, 14, 110";
        const strength = pale ? 0.07 : Math.abs(light);
        shade.addColorStop(0, `rgba(${tint}, ${strength})`);
        shade.addColorStop(1, `rgba(${tint}, ${strength * 0.25})`);
        c.fillStyle = layer === "finish" ? "rgb(0, 96, 0)" : shade;
        c.beginPath();
        c.arc(x, y, r, 0, TURN);
        c.fill();
      }
    }
    const print = layer === "relief" ? "#9c9c9c" : layer === "finish" ? varnish : pale ? INK.night : "#ffffff";
    c.fillStyle = c.strokeStyle = print;
    c.save();
    c.translate(112, 96);
    c.scale(2.5, 2.5);
    c.fill(MARK);
    c.restore();
    c.textBaseline = "alphabetic";
    c.font = `700 78px ${FONT}`;
    c.fillText("NexusPay", 236, 172);
    c.lineWidth = 11;
    c.lineCap = "round";
    for (let i = 0; i < 4; i++) {
      c.beginPath();
      c.arc(1496, 142, 22 + i * 25, -0.72, 0.72);
      c.stroke();
    }
    // Digits are pressed up out of the plastic, so they are the tallest part of the relief.
    if (layer === "relief") c.fillStyle = "#ffffff";
    c.font = `640 104px ${FONT}`;
    c.letterSpacing = "5px";
    c.fillText(number, 110, 742);
    c.letterSpacing = "0px";
    if (layer === "relief") return;
    c.globalAlpha = 0.82;
    c.font = `540 46px ${FONT}`;
    c.fillText(holder, 112, 948);
    c.globalAlpha = 1;
    c.textAlign = "right";
    c.font = brand === "Visa" ? `italic 860 118px ${FONT}` : `760 86px ${FONT}`;
    c.fillText(brand === "Visa" ? "VISA" : brand, 1604, 954);
  };
}
export const cardFront = (face: CardFace) => ({
  map: drawing(1720, 1082, paintCard(face, "ink")),
  bump: drawing(1720, 1082, paintCard(face, "relief"), true),
  finish: drawing(1720, 1082, paintCard(face, "finish"), true),
});
export const cardBack = (color: string = INK.cobalt) =>
  drawing(860, 541, (c) => {
    c.fillStyle = color;
    c.fillRect(0, 0, 860, 541);
    c.fillStyle = "#090a22";
    c.fillRect(0, 58, 860, 98);
    c.fillStyle = "#f3f5fc";
    c.fillRect(54, 212, 540, 66);
    c.fillStyle = INK.night;
    c.font = `600 25px ${FONT}`;
    c.fillText("Simulated money. No real funds move.", 72, 254);
  });

/** The look of a QR code. It is a drawing and cannot be scanned. */
function code(c: Brush, x: number, y: number, size: number, color: string) {
  const n = 25;
  const cell = size / n;
  const corner = (i: number, j: number) => (i < 8 && j < 8) || (i > 16 && j < 8) || (i < 8 && j > 16);
  c.fillStyle = color;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++)
      if (!corner(i, j) && Math.sin(i * 12.9898 + j * 78.233) * 43758.5453 - Math.floor(Math.sin(i * 12.9898 + j * 78.233) * 43758.5453) > 0.52)
        c.fillRect(x + i * cell, y + j * cell, cell * 1.02, cell * 1.02);
  for (const [i, j] of [[0, 0], [18, 0], [0, 18]]) {
    c.strokeStyle = color;
    c.lineWidth = cell;
    c.strokeRect(x + (i + 0.5) * cell, y + (j + 0.5) * cell, cell * 6, cell * 6);
    c.fillRect(x + (i + 2) * cell, y + (j + 2) * cell, cell * 3, cell * 3);
  }
}
const lines = (c: Brush, x: number, y: number, w: number, rows: number, gap: number, h: number) => {
  c.fillStyle = "#ccd2e8";
  c.beginPath();
  for (let i = 0; i < rows; i++) {
    c.roundRect(x, y + i * gap, w * (0.62 - (i % 3) * 0.09), h, h / 2);
    c.roundRect(x + w * 0.8, y + i * gap, w * 0.2, h, h / 2);
  }
  c.fill();
};

/** An invoice with a heading, a few lines and a total. */
export const letter = () =>
  drawing(640, 850, (c) => {
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, 640, 850);
    c.save();
    c.translate(58, 58);
    c.scale(1.7, 1.7);
    c.fillStyle = INK.cobalt;
    c.fill(MARK);
    c.restore();
    c.fillStyle = INK.night;
    c.font = `740 62px ${FONT}`;
    c.fillText("Invoice", 58, 206);
    lines(c, 58, 268, 524, 5, 54, 18);
    c.fillStyle = INK.night;
    c.fillRect(58, 566, 524, 3);
    c.font = `640 36px ${FONT}`;
    c.fillText("Total", 58, 634);
    c.textAlign = "right";
    c.font = `740 48px ${FONT}`;
    c.fillText("₹2,950", 582, 636);
    c.fillStyle = INK.cobalt;
    c.beginPath();
    c.roundRect(58, 706, 524, 82, 41);
    c.fill();
    c.fillStyle = "#ffffff";
    c.textAlign = "center";
    c.font = `660 34px ${FONT}`;
    c.fillText("Pay invoice", 320, 759);
  });
/** A till receipt. Its zigzag edge is cut in the shape, not drawn. */
export const slip = (title: string) =>
  drawing(480, 900, (c) => {
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, 480, 900);
    c.textAlign = "center";
    c.fillStyle = INK.night;
    c.font = `740 46px ${FONT}`;
    c.fillText(title, 240, 110);
    c.font = `760 78px ${FONT}`;
    c.fillText("₹2,500", 240, 222);
    lines(c, 56, 290, 368, 5, 48, 15);
    code(c, 140, 570, 200, INK.night);
  });
/** The screen of the card terminal. */
export const screen = (title: string, amount: string) =>
  drawing(640, 560, (c) => {
    c.fillStyle = "#0b0d2e";
    c.fillRect(0, 0, 640, 560);
    c.textAlign = "center";
    c.fillStyle = "#aab4f5";
    c.font = `560 38px ${FONT}`;
    c.fillText(title, 320, 116);
    c.fillStyle = "#ffffff";
    c.font = `740 112px ${FONT}`;
    // Long amounts shrink to stay on the screen.
    const fit = Math.min(1, 560 / c.measureText(amount).width);
    c.font = `740 ${112 * fit}px ${FONT}`;
    c.fillText(amount, 320, 238);
    c.fillStyle = INK.cobalt;
    c.beginPath();
    c.roundRect(150, 330, 340, 128, 64);
    c.fill();
    c.fillStyle = c.strokeStyle = "#ffffff";
    c.font = `640 42px ${FONT}`;
    c.fillText("Tap card", 292, 409);
    c.lineWidth = 8;
    c.lineCap = "round";
    for (let i = 0; i < 3; i++) {
      c.beginPath();
      c.arc(400, 394, 10 + i * 15, -0.75, 0.75);
      c.stroke();
    }
  });
/** A phone showing a hosted checkout page. */
export const app = () =>
  drawing(640, 1320, (c) => {
    c.fillStyle = "#f5f7fd";
    c.fillRect(0, 0, 640, 1320);
    c.fillStyle = INK.cobalt;
    c.fillRect(0, 0, 640, 470);
    c.fillStyle = "#ffffff";
    c.font = `600 38px ${FONT}`;
    c.fillText("Handwoven stole", 56, 190);
    c.font = `760 110px ${FONT}`;
    c.fillText("₹1,299", 52, 318);
    c.beginPath();
    c.roundRect(56, 404, 528, 600, 44);
    c.fill();
    code(c, 140, 470, 360, INK.night);
    c.fillStyle = "#5a608a";
    c.textAlign = "center";
    c.font = `580 34px ${FONT}`;
    c.fillText("Scan with any UPI app", 320, 930);
    c.fillStyle = INK.night;
    c.beginPath();
    c.roundRect(56, 1080, 528, 118, 59);
    c.fill();
    c.fillStyle = "#ffffff";
    c.font = `660 44px ${FONT}`;
    c.fillText("Pay ₹1,299", 320, 1155);
  });
/** The front of a counter soundbox: a code to scan above, the speaker below. */
export const soundboxFace = () =>
  drawing(700, 900, (c) => {
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, 700, 900);
    c.fillStyle = INK.cobalt;
    c.beginPath();
    c.roundRect(60, 60, 580, 560, 56);
    c.fill();
    c.fillStyle = "#ffffff";
    c.beginPath();
    c.roundRect(150, 130, 400, 400, 30);
    c.fill();
    code(c, 180, 160, 340, INK.night);
    c.fillStyle = "#ffffff";
    c.textAlign = "center";
    c.font = `640 34px ${FONT}`;
    c.fillText("Scan and pay", 350, 585);
    c.fillStyle = INK.night;
    for (let y = 0; y < 5; y++)
      for (let x = 0; x < 15; x++) {
        c.beginPath();
        c.arc(133 + x * 31, 692 + y * 34, 8.5, 0, TURN);
        c.fill();
      }
  });

/**
 * Slow dunes of silk that fill the lower part of a scene. They fade into the page's
 * own background with distance, and also toward one side when text stands there.
 */
export function silk(steps: number) {
  const material = new ShaderMaterial({
    // Drawn first and never in front of anything, yet still blended with the page behind it.
    blending: CustomBlending,
    blendSrcAlpha: OneFactor,
    depthWrite: false,
    depthTest: false,
    uniforms: {
      time: { value: 0 },
      night: { value: 0 },
      /** Where the silk starts to show, as a share of the canvas width. */
      from: { value: 0 },
      size: { value: new Vector2(1, 1) },
      cobalt: { value: new Color("#4a5cf5") },
      mist: { value: new Color("#d3d9ee") },
      white: { value: new Color("#ffffff") },
      dark: { value: new Color("#15173f") },
    },
    vertexShader: /* glsl */ `
      uniform float time;
      varying vec3 at;
      varying vec3 facing;
      varying float high;
      float rise(vec2 p) {
        return 0.62 * sin(p.x * 0.42 + p.y * 0.18 + time * 0.16)
          + 0.36 * sin(p.y * 0.85 - time * 0.13 + p.x * 0.3)
          + 0.16 * sin((p.x + p.y * 1.3) * 1.1 + time * 0.2)
          + 0.05 * sin(p.x * 2.6 - p.y * 0.9 + time * 0.3);
      }
      void main() {
        vec3 p = position;
        p.z = rise(p.xy);
        float d = 0.04;
        vec3 n = normalize(vec3(rise(p.xy - vec2(d, 0.0)) - rise(p.xy + vec2(d, 0.0)), rise(p.xy - vec2(0.0, d)) - rise(p.xy + vec2(0.0, d)), 2.0 * d));
        high = p.z;
        facing = normalize(normalMatrix * n);
        vec4 view = modelViewMatrix * vec4(p, 1.0);
        at = view.xyz;
        gl_Position = projectionMatrix * view;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float night;
      uniform float from;
      uniform vec2 size;
      uniform vec3 cobalt;
      uniform vec3 mist;
      uniform vec3 white;
      uniform vec3 dark;
      varying vec3 at;
      varying vec3 facing;
      varying float high;
      void main() {
        vec3 n = normalize(facing);
        vec3 eye = normalize(-at);
        vec3 sun = normalize(vec3(-0.45, 0.8, 0.4));
        float lit = 0.5 + 0.5 * dot(n, sun);
        float edge = pow(1.0 - max(dot(n, eye), 0.0), 2.4);
        float shine = pow(max(dot(n, normalize(sun + eye)), 0.0), 34.0);
        // White cloth. Its folds hold the shade, and only the deepest ones turn cobalt.
        vec3 color = mix(mist, white, smoothstep(0.35, 0.95, lit));
        color = mix(color, cobalt, smoothstep(0.62, 0.12, lit) * 0.62 + smoothstep(-0.35, -1.05, high) * 0.3);
        color += edge * 0.12 + shine * 0.25;
        vec3 dusk = mix(dark, cobalt, smoothstep(0.25, 1.0, lit) * 0.5) + edge * 0.06 + shine * 0.12;
        color = mix(color, dusk, night);
        float far = smoothstep(17.0, 8.0, -at.z);
        float x = gl_FragCoord.x / size.x;
        gl_FragColor = vec4(color, far * smoothstep(from, from + 0.42, x + 0.001 + step(from, 0.0)));
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new Mesh(new PlaneGeometry(30, 16, steps, Math.round(steps * 0.55)), material);
  mesh.rotation.x = -Math.PI / 2 + 0.1;
  mesh.renderOrder = -1;
  return mesh;
}
/** Only the digits, printed on a see-through card. */
export const digits = (number: string) =>
  drawing(1720, 1082, (c) => {
    c.clearRect(0, 0, 1720, 1082);
    c.fillStyle = "#ffffff";
    c.font = `640 88px ${FONT}`;
    c.textAlign = "right";
    c.letterSpacing = "5px";
    // Low enough to show below the card in front.
    c.fillText(number, 1610, 1016);
  });
