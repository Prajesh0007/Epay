/** The things that appear in scenes. All of them belong to taking a payment. */
import {
  BoxGeometry,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  PlaneGeometry,
  Shape,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
  type Material,
  type Texture,
} from "three";
import { bar, bend, cut, facing, plate, ring, turned, wheel, wire } from "./parts";
import { app, cardBack, cardFront, INK, letter, screen, slip, soundboxFace, struck, TURN, type CardFace, type Materials } from "./studio";

export type Made = { group: Group; move?: (time: number) => void };
export type ObjectName =
  | "chip"
  | "coins"
  | "cycle"
  | "invoice"
  | "key"
  | "padlock"
  | "pass"
  | "phone"
  | "receipt"
  | "shield"
  | "shop"
  | "soundbox"
  | "tag"
  | "terminal"
  | "vault"
  | "wallet";

const add = (to: Group, shape: BufferGeometry, material: Material | Material[], x = 0, y = 0, z = 0) => {
  const mesh = new Mesh(shape, material);
  mesh.position.set(x, y, z);
  to.add(mesh);
  return mesh;
};
const printed = (map: Texture, glow = 0) =>
  new MeshPhysicalMaterial({
    map,
    roughness: glow ? 0.12 : 0.5,
    clearcoat: glow ? 1 : 0.2,
    clearcoatRoughness: 0.05,
    // Paper lets a little light through, so it never turns grey.
    ...{ emissive: "#ffffff", emissiveMap: map, emissiveIntensity: glow || 0.22 },
  });

export const CARD_W = 3.4;
export const CARD_H = 2.14;

/** The contact plate: eight pads cut apart by fine grooves, set into the surface. */
function contacts(m: Materials, w = 0.42, h = 0.34) {
  const group = new Group();
  add(group, cut(plate(w, h, h * 0.2), 0.012, 0.004), m.night);
  const pw = w * 0.31;
  const ph = h * 0.2;
  for (let i = 0; i < 4; i++)
    for (const side of [-1, 1]) add(group, cut(plate(pw, ph, ph * 0.2), 0.012, 0.003, 5), m.steel, side * (w * 0.31), (1.5 - i) * h * 0.232, 0.009);
  add(group, cut(plate(w * 0.24, h * 0.62, w * 0.06), 0.012, 0.003, 6), m.steel, 0, 0, 0.009);
  return group;
}

export function card(m: Materials, face: CardFace, frosted = false) {
  const group = new Group();
  const outline = plate(CARD_W, CARD_H, 0.19);
  if (frosted) {
    add(group, cut(outline, 0.05, 0.016), m.frost);
    return { group, print: (_: CardFace) => {} };
  }
  // Two printed sheets with a white core between them, as on a real card.
  const skin = new MeshPhysicalMaterial({ color: face.color ?? INK.cobalt, roughness: 0.5 });
  const sheet = cut(outline, 0.012, 0.006);
  add(group, cut(plate(CARD_W + 0.012, CARD_H + 0.012, 0.196), 0.02, 0), m.white);
  add(group, sheet, skin, 0, 0, 0.022);
  add(group, sheet, skin, 0, 0, -0.022);
  const front = new MeshPhysicalMaterial({ roughness: 1, clearcoat: 0.18, clearcoatRoughness: 0.3, bumpScale: 5 });
  const back = new MeshPhysicalMaterial({ map: cardBack(face.color), roughness: 0.5, clearcoat: 0.3 });
  const top = facing(outline, CARD_W, CARD_H);
  add(group, top, front, 0, 0, 0.0355);
  add(group, top, back, 0, 0, -0.0355).rotation.y = Math.PI;
  const chip = contacts(m, 0.46, 0.36);
  chip.position.set(-1.19, 0.26, 0.036);
  group.add(chip);
  function print(next: CardFace) {
    front.map?.dispose();
    front.bumpMap?.dispose();
    front.roughnessMap?.dispose();
    const { map, bump, finish } = cardFront(next);
    front.map = map;
    front.bumpMap = bump;
    front.roughnessMap = finish;
    skin.color.set(next.color ?? INK.cobalt);
  }
  print(face);
  return { group, print };
}

/** A milled coin with its currency sign struck into both faces. */
export function coin(m: Materials, mark: string, r = 0.42, material: MeshPhysicalMaterial = m.cobalt) {
  const group = new Group();
  const stamped = material.clone();
  stamped.bumpMap = struck(mark);
  stamped.bumpScale = 7;
  add(group, cut(wheel(84, r, { spokes: 0, hub: 0.001, tooth: r * 0.022 }), r * 0.2, r * 0.035), material);
  const face = new CircleGeometry(r * 0.985, 72);
  add(group, face, stamped, 0, 0, r * 0.137);
  add(group, face, stamped, 0, 0, -r * 0.137).rotation.y = Math.PI;
  return group;
}

/** Paper with a cut zigzag at the foot, curling a little like paper off a roll. */
function paper(m: Materials, map: Texture, w: number, h: number, curl: number, teeth = 0) {
  const sheet = new PlaneGeometry(w, h, 1, 40);
  if (teeth) {
    // The last row of points follows the zigzag, so the printed picture stays in one piece.
    const { position } = sheet.attributes;
    for (let i = 0; i < position.count; i++) if (position.getY(i) < -h / 2 + 0.001) position.setY(i, -h / 2 + 0.03);
  }
  const material = printed(map);
  material.side = 2;
  const group = new Group();
  add(group, bend(sheet, curl), material);
  if (teeth)
    for (let i = 0; i < teeth; i++) {
      const point = new Shape();
      const x = -w / 2 + (i / teeth) * w;
      point.moveTo(x, -h / 2 + 0.032);
      point.lineTo(x + w / teeth, -h / 2 + 0.032);
      point.lineTo(x + w / teeth / 2, -h / 2 - 0.045);
      point.closePath();
      add(group, bend(cut(point, 0.002, 0, 1), curl), m.white);
    }
  return group;
}

/** The machine on a shop counter that a customer taps a card on. */
export function terminal(m: Materials, receipt = true) {
  const group = new Group();
  const profile = plate(1.6, 2.8, 0.26);
  add(group, cut(profile, 0.34, 0.07), m.white);
  add(group, cut(plate(1.5, 2.7, 0.22), 0.02, 0.01), m.mist, 0, 0, 0.246);
  add(group, cut(plate(1.36, 1.24, 0.12), 0.05, 0.02), m.night, 0, 0.6, 0.27);
  add(group, facing(plate(1.26, 1.1, 0.08), 1.26, 1.1), printed(screen(), 0.55), 0, 0.6, 0.318);
  const button = cut(plate(0.36, 0.19, 0.06), 0.05, 0.018, 6);
  for (let i = 0; i < 12; i++)
    add(group, button, i === 11 ? m.cobalt : i === 9 ? m.night : m.white, ((i % 3) - 1) * 0.44, -0.3 - Math.floor(i / 3) * 0.27, 0.29);
  add(group, new CylinderGeometry(0.05, 0.05, 1.3, 24).rotateZ(Math.PI / 2), m.night, 0, 1.36, 0.1);
  if (receipt) {
    const roll = paper(m, slip("Paid"), 1.06, 1.5, 0.16, 12);
    roll.rotation.set(0.32, 0, Math.PI);
    roll.scale.x = -1;
    roll.position.set(0, 2.02, -0.12);
    group.add(roll);
  }
  return group;
}

/** A round-doored safe. `open` goes from 0, shut and bolted, to 1, wide open. */
export function vault(m: Materials) {
  const group = new Group();
  const front = plate(2.7, 2.5, 0.3);
  front.holes.push(ring(1.2, 0.95).holes[0]);
  add(group, cut(front, 1.1, 0.05, 48), m.white);
  add(group, cut(plate(2.62, 2.42, 0.28), 0.1, 0.03), m.mist, 0, 0, -0.62);
  add(group, cut(ring(1.09, 0.95), 0.06, 0.02, 64), m.steel, 0, 0, 0.6);
  for (const x of [-0.85, 0.85]) add(group, cut(plate(0.5, 0.2, 0.06), 0.8, 0.02), m.night, x, -1.36, 0);
  for (let i = 0; i < 6; i++) {
    const one = coin(m, "₹", 0.34, i % 2 ? m.white : m.cobalt);
    one.rotation.x = -Math.PI / 2;
    one.position.set(i < 3 ? -0.32 : 0.36, -0.68 + (i % 3) * 0.1, -0.05);
    group.add(one);
  }
  const hinge = new Group();
  hinge.position.set(1.02, 0, 0.66);
  const door = new Group();
  door.position.x = -1.02;
  hinge.add(door);
  group.add(hinge);
  add(group, new CylinderGeometry(0.07, 0.07, 0.9, 24), m.steel, 1.08, 0, 0.66);
  add(door, cut(ring(0.93, 0.001), 0.2, 0.03, 64), m.cobalt);
  add(door, cut(ring(0.74, 0.66), 0.03, 0.012, 64), m.steel, 0, 0, 0.14);
  const bolts = Array.from({ length: 8 }, (_, i) => {
    const bolt = add(door, new CylinderGeometry(0.055, 0.055, 0.3, 18).rotateZ(Math.PI / 2), m.steel);
    bolt.rotation.z = (i / 8) * TURN;
    return bolt;
  });
  const handle = new Group();
  handle.position.z = 0.26;
  door.add(handle);
  add(handle, new TorusGeometry(0.4, 0.045, 18, 64), m.steel);
  add(handle, new CylinderGeometry(0.12, 0.12, 0.24, 32).rotateX(Math.PI / 2), m.steel, 0, 0, -0.02);
  for (let i = 0; i < 3; i++) add(handle, new CylinderGeometry(0.03, 0.03, 0.8, 14), m.steel).rotation.z = (i / 3) * Math.PI;
  return {
    group,
    set(open: number) {
      hinge.rotation.y = open * 1.9;
      handle.rotation.z = -open * TURN * 1.25;
      // Bolts draw back into the door before it can swing.
      const out = 0.82 + 0.13 * Math.max(0, 1 - open * 5);
      bolts.forEach((bolt, i) => bolt.position.set(Math.cos((i / 8) * TURN) * out, Math.sin((i / 8) * TURN) * out, -0.02));
    },
  };
}

const tick = (r: number) => wire([[-0.32, 0.02, 0], [-0.1, -0.2, 0], [-0.08, -0.2, 0], [0.36, 0.32, 0]], r);

/** A round seal with a tick, shown when something is paid. */
export function paidSeal(m: Materials) {
  const group = new Group();
  add(group, cut(wheel(16, 0.9, { spokes: 0, hub: 0.001, tooth: 0.08 }), 0.16, 0.05, 48), m.cobalt);
  add(group, cut(ring(0.66, 0.6), 0.02, 0.008, 64), m.white, 0, 0, 0.14);
  add(group, tick(0.07), m.white, 0, 0, 0.17);
  return group;
}

export const makers: Record<ObjectName, (m: Materials) => Made> = {
  terminal(m) {
    const group = new Group();
    const till = terminal(m);
    till.scale.setScalar(0.66);
    till.position.y = -0.34;
    group.add(till);
    return { group };
  },
  phone(m) {
    const group = new Group();
    add(group, cut(plate(1.2, 2.4, 0.2), 0.1, 0.035), m.steel);
    add(group, cut(plate(1.2, 2.4, 0.2), 0.02, 0.01), m.night, 0, 0, 0.09);
    add(group, facing(plate(1.12, 2.31, 0.16), 1.12, 2.31), printed(app(), 0.4), 0, 0, 0.112);
    add(group, cut(plate(0.32, 0.075, 0.037), 0.01, 0.003), m.night, 0, 1.03, 0.118);
    add(group, cut(plate(0.03, 0.34, 0.012), 0.06, 0.006), m.steel, 0.645, 0.42, 0);
    const paid = coin(m, "₹", 0.34);
    group.add(paid);
    group.rotation.z = 0.08;
    return {
      group,
      move(t) {
        paid.position.set(0.82, -0.62 + Math.sin(t * 1.2) * 0.06, 0.42);
        paid.rotation.y = -0.4 + Math.sin(t * 0.8) * 0.5;
      },
    };
  },
  invoice(m) {
    const group = new Group();
    group.add(paper(m, letter(), 1.62, 2.15, 0.14));
    const seal = paidSeal(m);
    seal.scale.setScalar(0.36);
    seal.position.set(0.62, 0.72, 0.16);
    group.add(seal);
    group.scale.setScalar(0.98);
    return { group };
  },
  receipt(m) {
    const group = new Group();
    group.add(paper(m, slip("Receipt"), 1.24, 2.32, 0.22, 14));
    // Money asked back: the one place a warm color belongs.
    const back = new Group();
    add(back, new TorusGeometry(0.25, 0.055, 18, 48, TURN * 0.76), m.coral);
    const tip = add(back, new ConeGeometry(0.13, 0.22, 28), m.coral, 0.25, -0.06, 0);
    tip.rotation.z = Math.PI;
    back.position.set(0.6, -0.55, 0.36);
    group.add(back);
    return { group, move: (t) => (back.rotation.z = Math.sin(t * 0.9) * 0.35) };
  },
  cycle(m) {
    const group = new Group();
    const spin = new Group();
    for (let i = 0; i < 2; i++) {
      const half = new Group();
      add(half, new TorusGeometry(0.98, 0.085, 20, 80, Math.PI * 0.78), i ? m.night : m.cobalt);
      const a = Math.PI * 0.78 + 0.1;
      const tip = add(half, new ConeGeometry(0.2, 0.34, 36), i ? m.night : m.cobalt, Math.cos(a) * 0.98, Math.sin(a) * 0.98, 0);
      tip.rotation.z = a;
      half.rotation.z = i * Math.PI;
      spin.add(half);
    }
    const middle = coin(m, "₹", 0.6, m.white);
    group.add(spin, middle);
    return {
      group,
      move(t) {
        spin.rotation.z = -t * 0.4;
        middle.rotation.y = Math.sin(t * 0.7) * 0.4;
      },
    };
  },
  wallet(m) {
    const group = new Group();
    add(group, cut(plate(2.2, 1.6, 0.22), 0.12, 0.05), m.night, 0, -0.16, -0.16);
    const slipIn = (material: Material, x: number, y: number, z: number, turn: number) => {
      add(group, cut(plate(1.86, 1.18, 0.1), 0.02, 0.008), material, x, y, z).rotation.z = turn;
    };
    slipIn(m.white, 0.05, 0.5, -0.02, 0.05);
    slipIn(m.cobalt, -0.04, 0.32, 0.05, -0.02);
    const pads = contacts(m, 0.26, 0.2);
    pads.position.set(-0.68, 0.68, 0.075);
    group.add(pads);
    add(group, cut(plate(2.2, 1.24, 0.22), 0.1, 0.05), m.night, 0, -0.34, 0.16);
    add(group, cut(plate(0.7, 0.4, 0.18), 0.08, 0.03), m.cobalt, 0.86, -0.26, 0.29);
    add(group, new SphereGeometry(0.08, 28, 18), m.steel, 0.72, -0.26, 0.36);
    return { group };
  },
  coins(m) {
    const group = new Group();
    const pile = [m.cobalt, m.white, m.cobalt, m.mist, m.white, m.cobalt, m.white, m.mist, m.cobalt];
    pile.forEach((material, i) => {
      const [x, y] = i < 6 ? [-0.52, i] : [0.52, i - 6];
      const one = coin(m, "₹", 0.5, material);
      one.rotation.x = -Math.PI / 2;
      one.position.set(x + Math.sin(i * 2.3) * 0.035, -0.9 + y * 0.145, Math.cos(i * 1.7) * 0.035);
      group.add(one);
    });
    const top = coin(m, "₹", 0.5);
    group.add(top);
    group.rotation.x = 0.3;
    return {
      group,
      move(t) {
        top.position.set(0.52, 0.22 + Math.sin(t * 1.4) * 0.05, 0.1);
        top.rotation.y = Math.sin(t * 0.7) * 0.7;
      },
    };
  },
  shield(m) {
    const group = new Group();
    const outline = (k: number) => {
      const s = new Shape();
      s.moveTo(0, 1.02 * k);
      s.bezierCurveTo(0.3 * k, 0.86 * k, 0.6 * k, 0.78 * k, 0.84 * k, 0.78 * k);
      s.bezierCurveTo(0.88 * k, 0.05 * k, 0.66 * k, -0.62 * k, 0, -1.02 * k);
      s.bezierCurveTo(-0.66 * k, -0.62 * k, -0.88 * k, 0.05 * k, -0.84 * k, 0.78 * k);
      s.bezierCurveTo(-0.6 * k, 0.78 * k, -0.3 * k, 0.86 * k, 0, 1.02 * k);
      return s;
    };
    const { group: behind } = card(m, { brand: "Visa", number: "•••• 4242", color: INK.night });
    behind.scale.setScalar(0.62);
    behind.position.set(0.3, 0.12, -0.42);
    behind.rotation.z = 0.2;
    group.add(behind);
    const guard = new Group();
    add(guard, cut(outline(0.96), 0.2, 0.06, 30), m.cobalt);
    add(guard, cut(outline(0.76), 0.02, 0.012, 30), m.white, 0, 0.01, 0.165);
    add(guard, tick(0.075), m.cobalt, 0, 0, 0.22);
    guard.position.set(-0.2, -0.05, 0.2);
    group.add(guard);
    return { group };
  },
  soundbox(m) {
    const group = new Group();
    add(group, cut(plate(1.5, 1.94, 0.24), 0.5, 0.08), m.white);
    add(group, facing(plate(1.44, 1.85, 0.2), 1.44, 1.85), printed(soundboxFace()), 0, 0, 0.334);
    add(group, cut(plate(0.7, 0.1, 0.05), 0.2, 0.02), m.night, 0, 1.06, 0);
    // It says each payment out loud.
    const waves = [0, 1, 2].map((i) => {
      const arc = add(group, new TorusGeometry(0.3 + i * 0.2, 0.035, 14, 40, 1.5), m.cobalt, 0.72, -0.55, 0.1);
      arc.rotation.z = -0.75;
      return arc;
    });
    group.position.x = -0.18;
    return {
      group,
      move: (t) => waves.forEach((w, i) => w.scale.setScalar(0.9 + 0.12 * Math.max(0, Math.sin(t * 3 - i * 0.9)))),
    };
  },
  padlock(m) {
    const group = new Group();
    add(group, cut(plate(1.42, 1.16, 0.24), 0.44, 0.07), m.cobalt, 0, -0.36, 0);
    const pads = contacts(m, 0.62, 0.5);
    pads.position.set(0, -0.36, 0.295);
    group.add(pads);
    add(group, wire([[-0.44, 0.1, 0], [-0.44, 0.44, 0], [-0.31, 0.82, 0], [0, 0.98, 0], [0.31, 0.82, 0], [0.44, 0.44, 0], [0.44, 0.1, 0]], 0.1), m.steel);
    return { group };
  },
  key(m) {
    const group = new Group();
    const inner = new Group();
    add(inner, cut(ring(0.52, 0.36), 0.16, 0.04, 48), m.cobalt, 0, 0.86, 0);
    add(inner, cut(ring(0.37, 0.001), 0.06, 0.02, 48), m.white, 0, 0.86, 0);
    const pads = contacts(m, 0.34, 0.28);
    pads.position.set(0, 0.86, 0.055);
    inner.add(pads);
    add(inner, turned([[0.1, -1.18], [0.13, -1.12], [0.09, -1.04], [0.085, 0.18], [0.15, 0.24], [0.15, 0.33], [0.1, 0.37]], 32), m.steel);
    [0.42, 0.26, 0.42, 0.34].forEach((long, i) => add(inner, cut(plate(long, 0.13, 0.02), 0.09, 0.008), m.steel, 0.06 + long / 2, -1.0 + i * 0.17, 0));
    inner.position.y = 0.1;
    group.add(inner);
    group.rotation.z = -0.55;
    return { group };
  },
  pass(m) {
    const group = new Group();
    const badge = (front: Material, ink: Material, x: number, y: number, z: number, turn: number) => {
      const one = new Group();
      const s = plate(1.12, 1.62, 0.14);
      add(one, cut(s, 0.05, 0.018), front);
      add(one, cut(plate(0.32, 0.07, 0.035), 0.06, 0.004), ink, 0, 0.66, 0.02);
      add(one, cut(ring(0.17, 0.001), 0.04, 0.02, 40), ink, 0, 0.2, 0.05);
      const body = new Shape().absarc(0, 0, 0.32, 0, Math.PI, false);
      add(one, cut(body, 0.04, 0.02, 32), ink, 0, -0.32, 0.05);
      add(one, cut(plate(0.56, 0.07, 0.035), 0.02, 0.006), ink, 0, -0.55, 0.04);
      one.position.set(x, y, z);
      one.rotation.z = turn;
      group.add(one);
    };
    badge(m.night, m.white, 0.5, 0.16, -0.4, -0.16);
    badge(m.cobalt, m.white, -0.24, -0.08, 0.1, 0.1);
    return { group };
  },
  chip(m) {
    const group = new Group();
    add(group, cut(plate(1.7, 1.7, 0.16), 0.2, 0.04), m.night);
    const pads = contacts(m, 1.2, 1.0);
    pads.position.z = 0.15;
    group.add(pads);
    const pin = cut(plate(0.26, 0.1, 0.03), 0.06, 0.01, 4);
    for (let side = 0; side < 4; side++)
      for (let i = 0; i < 5; i++) {
        const leg = new Group();
        add(leg, pin, m.steel, 1.0, (i - 2) * 0.28, 0);
        leg.rotation.z = (side * Math.PI) / 2;
        group.add(leg);
      }
    return { group };
  },
  shop(m) {
    const group = new Group();
    add(group, new BoxGeometry(1.9, 1.24, 1), m.white, 0, -0.42, 0);
    add(group, cut(plate(0.5, 0.86, 0.05), 0.05, 0.01), m.night, -0.5, -0.58, 0.51);
    add(group, cut(plate(0.86, 0.56, 0.05), 0.05, 0.01), m.night, 0.36, -0.42, 0.51);
    add(group, cut(plate(2.3, 0.12, 0.04), 1.4, 0.02), m.mist, 0, -1.1, 0.1);
    for (let i = 0; i < 6; i++) {
      const strip = new CylinderGeometry(0.5, 0.5, 0.35, 28, 1, false, 0, Math.PI / 2).rotateZ(Math.PI / 2);
      add(group, strip, i % 2 ? m.white : m.cobalt, (i - 2.5) * 0.352, 0.2, 0.42).rotation.x = -Math.PI / 2;
      add(group, new CylinderGeometry(0.176, 0.176, 0.05, 24).rotateX(Math.PI / 2), i % 2 ? m.white : m.cobalt, (i - 2.5) * 0.352, 0.18, 0.9);
    }
    const sign = coin(m, "₹", 0.36);
    sign.position.set(0, 0.96, 0.3);
    group.add(sign);
    return { group, move: (t) => (sign.rotation.y = Math.sin(t * 0.8) * 0.5) };
  },
  tag(m) {
    const group = new Group();
    add(group, cut(plate(1.24, 1.66, 0.24), 0.14, 0.05), m.cobalt, 0, -0.2, 0);
    add(group, cut(ring(0.15, 0.08), 0.04, 0.02, 32), m.steel, 0, 0.4, 0.12);
    add(group, new TorusGeometry(0.42, 0.026, 14, 60), m.steel, 0, 0.82, 0.02).rotation.y = 0.7;
    for (const [x, y] of [[-0.23, 0], [0.23, -0.64]]) add(group, new TorusGeometry(0.125, 0.045, 14, 40), m.white, x, y, 0.13);
    add(group, cut(bar(-0.3, -0.68, 0.3, 0.04, 0.045), 0.04, 0.02), m.white, 0, 0, 0.13);
    group.rotation.z = 0.16;
    return { group };
  },
  vault(m) {
    const { group, set } = vault(m);
    group.scale.setScalar(0.72);
    return { group, move: (t) => set(0.32 + Math.sin(t * 0.5) * 0.1) };
  },
};

/** Columns whose heights follow real daily totals. The best day stands out in the darkest color. */
export function skyline(m: Materials, count: number) {
  const group = new Group();
  const gap = 4.8 / count;
  const block = cut(plate(gap * 0.68, 1, gap * 0.12), 0.34, 0.012, 5).translate(0, 0.5, 0);
  const columns = Array.from({ length: count }, (_, i) => add(group, block, m.cobalt, (i - (count - 1) / 2) * gap, -0.85, 0));
  add(group, cut(plate(5.3, 0.9, 0.16), 0.05, 0.02).rotateX(-Math.PI / 2), m.white, 0, -0.9, 0);
  let heights: number[] = columns.map(() => 0.02);
  const now = [...heights];
  return {
    group,
    set(values: number[]) {
      const most = Math.max(...values, 1);
      heights = columns.map((_, i) => 0.03 + ((values[i] ?? 0) / most) * 1.75);
      const best = values.some(Boolean) ? values.indexOf(most) : -1;
      columns.forEach((c, i) => (c.material = i === best ? m.night : m.cobalt));
    },
    grow(pull: number) {
      columns.forEach((c, i) => {
        now[i] += (heights[i] - now[i]) * pull;
        c.scale.y = now[i];
      });
    },
  };
}
