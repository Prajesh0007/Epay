/** Shapes that are cut, turned or bent, and used by more than one object. */
import {
  CatmullRomCurve3,
  ExtrudeGeometry,
  LatheGeometry,
  Path,
  Shape,
  ShapeGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
} from "three";
import { TURN } from "./studio";

const at = (r: number, a: number) => [Math.cos(a) * r, Math.sin(a) * r] as const;

export function plate(width: number, height: number, r: number) {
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

/** Give a shape thickness, with fine beveled edges that catch the light. */
export function cut(shape: Shape | Shape[], depth: number, bevel = 0.012, curve = 14) {
  const body = new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
    curveSegments: curve,
  });
  return body.translate(0, 0, -depth / 2);
}

/** A flat face whose picture runs from edge to edge. */
export function facing(shape: Shape, width: number, height: number, curve = 14) {
  const sheet = new ShapeGeometry(shape, curve);
  const { position, uv } = sheet.attributes;
  for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i) / width + 0.5, position.getY(i) / height + 0.5);
  return sheet;
}

export function ring(outer: number, inner: number) {
  const s = new Shape().absarc(0, 0, outer, 0, TURN, false);
  s.holes.push(new Path().absarc(0, 0, inner, 0, TURN, true));
  return s;
}

/** A wheel with cut teeth, a hub and spokes. Without spokes the middle is left open up to `hub`. */
export function wheel(teeth: number, r: number, { spokes = 5, hub = 0.09, tooth = 0.05, rim = 0.085 } = {}) {
  const s = new Shape();
  const step = TURN / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    if (i) s.lineTo(...at(r - tooth, a));
    else s.moveTo(...at(r - tooth, a));
    s.lineTo(...at(r - tooth, a + step * 0.3));
    s.lineTo(...at(r, a + step * 0.45));
    s.lineTo(...at(r, a + step * 0.75));
  }
  s.closePath();
  if (!spokes) {
    s.holes.push(new Path().absarc(0, 0, hub, 0, TURN, true));
    return s;
  }
  const far = r - tooth - rim;
  const close = hub + 0.05;
  const half = Math.min(0.03 + r * 0.02, 0.045);
  for (let k = 0; k < spokes; k++) {
    const from = (k / spokes) * TURN;
    const to = ((k + 1) / spokes) * TURN;
    const window = new Path();
    window.moveTo(...at(close, from + half / close));
    window.lineTo(...at(far, from + half / far));
    window.absarc(0, 0, far, from + half / far, to - half / far, false);
    window.lineTo(...at(close, to - half / close));
    window.absarc(0, 0, close, to - half / close, from + half / close, true);
    s.holes.push(window);
  }
  return s;
}

/** A bar with round ends between two points. */
export function bar(ax: number, ay: number, bx: number, by: number, w: number) {
  const a = Math.atan2(by - ay, bx - ax);
  const s = new Shape();
  s.absarc(ax, ay, w, a + Math.PI / 2, a + Math.PI * 1.5, false);
  s.absarc(bx, by, w * 0.8, a - Math.PI / 2, a + Math.PI / 2, false);
  return s;
}

/** Curl a sheet along its height. */
export function bend<T extends BufferGeometry>(sheet: T, amount: number) {
  const { position } = sheet.attributes;
  for (let i = 0; i < position.count; i++) position.setZ(i, position.getZ(i) + Math.sin(position.getY(i) * 1.5) * amount);
  sheet.computeVertexNormals();
  return sheet;
}

/** Turn a profile on a lathe. Points are given as radius and height, from the bottom up. */
export const turned = (profile: [r: number, y: number][], sides = 56) =>
  new LatheGeometry(
    profile.map(([r, y]) => new Vector2(Math.max(r, 0.0001), y)),
    sides,
  );

export function wire(points: [x: number, y: number, z: number][], r: number, closed = false, steps = 90) {
  const curve = new CatmullRomCurve3(
    points.map((p) => new Vector3(...p)),
    closed,
  );
  return new TubeGeometry(curve, steps, r, 14, closed);
}
