// Where everything in the village goes, in block coordinates (x east, z south). Pure data, so
// it can be tested without a 3D context.

export interface Point {
  x: number;
  z: number;
}

export interface Rect extends Point {
  w: number;
  d: number;
}

export type Side = "N" | "S" | "E" | "W";

export interface BuildingPlan {
  key: string;
  // "lot": an empty plot where you can build a new repo.
  kind: "repo" | "jeb" | "lot";
  // Outer footprint, walls included.
  rect: Rect;
  // Which wall the door is in, the door block, and the block just outside it.
  front: Side;
  door: Point;
  doorstep: Point;
  // Beside the door, outside: the sign post.
  sign: Point;
  // Inside: a desk and the spot behind it where a villager works, facing the door.
  desks: { desk: Point; seat: Point }[];
  // Inside, near the door: where villagers with a question wait with a hand up.
  helpSpots: Point[];
  // Inside: a spot for the building's main character (Jeb) or an idle villager.
  center: Point;
}

export interface VillagePlan {
  buildings: BuildingPlan[];
  paths: Point[];
  trees: Point[];
  bounds: Rect;
  spawn: Point & { yaw: number };
}

export const DESKS = 6;
// The empty plot's key. Repo keys always have a slash, so it can't clash.
export const LOT = "+new";
const REPO_W = 13;
const REPO_D = 11;
const JEB = 13;
const SLOT = 24;
const RING = 10;

// Slot offsets around the center, nearest first: the ring of 8, then the ring of 16, ...
export function slots(count: number): Point[] {
  const out: Point[] = [];
  for (let ring = 1; out.length < count; ring++) {
    const ringSlots: Point[] = [];
    for (let x = -ring; x <= ring; x++)
      for (let z = -ring; z <= ring; z++) if (Math.max(Math.abs(x), Math.abs(z)) === ring) ringSlots.push({ x, z });
    // Fill the north and south first, so the first few houses line up facing the hall.
    ringSlots.sort((a, b) => Math.abs(a.x) - Math.abs(b.x) || a.z - b.z || a.x - b.x);
    out.push(...ringSlots);
  }
  return out.slice(0, count);
}

// Maps interior coordinates (u across the front, v from the back wall toward the door) to world
// coordinates for a building whose door faces `front`.
function frame(rect: Rect, front: Side, w: number, d: number) {
  return (u: number, v: number): Point => {
    switch (front) {
      case "S":
        return { x: rect.x + u, z: rect.z + v };
      case "N":
        return { x: rect.x + w - 1 - u, z: rect.z + d - 1 - v };
      case "E":
        return { x: rect.x + v, z: rect.z + w - 1 - u };
      case "W":
        return { x: rect.x + d - 1 - v, z: rect.z + u };
    }
  };
}

const outward: Record<Side, Point> = { S: { x: 0, z: 1 }, N: { x: 0, z: -1 }, E: { x: 1, z: 0 }, W: { x: -1, z: 0 } };

function plan(key: string, kind: BuildingPlan["kind"], center: Point, front: Side, w: number, d: number): BuildingPlan {
  const sideways = front === "E" || front === "W";
  const rect: Rect = {
    x: center.x - Math.floor((sideways ? d : w) / 2),
    z: center.z - Math.floor((sideways ? w : d) / 2),
    w: sideways ? d : w,
    d: sideways ? w : d,
  };
  const at = frame(rect, front, w, d);
  const mid = Math.floor(w / 2);
  const door = at(mid, d - 1);
  const out = outward[front];
  const doorstep = { x: door.x + out.x, z: door.z + out.z };
  const signBase = at(mid + 2, d - 1);
  const desks = Array.from({ length: DESKS }, (_, i) => {
    // Two rows of three desks in the back half. Villagers sit behind them, facing the door,
    // so you see their faces when you walk in.
    const col = i % 3;
    const row = Math.floor(i / 3);
    const u = 2 + col * Math.floor((w - 4) / 3) + 1;
    const v = 3 + row * 3;
    return { desk: at(u, v), seat: at(u, v - 1) };
  });
  // In the open space between the desks and the door, a few steps in.
  const helpRow = d - 4;
  const helpSpots = [at(mid - 2, helpRow), at(mid + 2, helpRow), at(mid - 4, helpRow), at(mid + 4, helpRow), at(mid - 1, helpRow - 1), at(mid + 1, helpRow - 1)];
  return {
    key,
    kind,
    rect,
    front,
    door,
    doorstep,
    sign: { x: signBase.x + out.x, z: signBase.z + out.z },
    desks,
    helpSpots,
    center: at(mid, Math.floor(d / 2)),
  };
}

// Deterministic pseudo-random numbers, so the village looks the same on every load.
function seeded(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

export function planVillage(repoKeys: string[]): VillagePlan {
  const keys = [...repoKeys].sort();
  const jeb = plan("jeb", "jeb", { x: 0, z: 0 }, "S", JEB, JEB);
  const buildings: BuildingPlan[] = [jeb];

  // Each repo gets the next slot, and the slot after the last one is an empty plot.
  slots(keys.length + 1).forEach((slot, i) => {
    const center = { x: slot.x * SLOT, z: slot.z * SLOT };
    // Doors face the hall.
    const front: Side = Math.abs(slot.x) > Math.abs(slot.z) ? (slot.x > 0 ? "W" : "E") : slot.z > 0 ? "N" : "S";
    buildings.push(i < keys.length ? plan(keys[i]!, "repo", center, front, REPO_W, REPO_D) : plan(LOT, "lot", center, front, REPO_W, REPO_D));
  });

  // A ring road around the hall, and a path from each door to it.
  const paths = new Map<string, Point>();
  const add = (p: Point) => paths.set(`${p.x},${p.z}`, p);
  for (let i = -RING; i <= RING; i++) {
    add({ x: i, z: -RING });
    add({ x: i, z: RING });
    add({ x: -RING, z: i });
    add({ x: RING, z: i });
  }
  for (const b of buildings) {
    const target = { x: Math.max(-RING, Math.min(RING, b.doorstep.x)), z: Math.max(-RING, Math.min(RING, b.doorstep.z)) };
    let { x, z } = b.doorstep;
    // Walk out from the door first, then across, so paths don't cut through the house.
    const outFirst = b.front === "N" || b.front === "S";
    const step = (axis: "x" | "z") => {
      const goal = axis === "x" ? target.x : target.z;
      while ((axis === "x" ? x : z) !== goal) {
        add({ x, z });
        if (axis === "x") x += Math.sign(goal - x);
        else z += Math.sign(goal - z);
      }
    };
    step(outFirst ? "z" : "x");
    step(outFirst ? "x" : "z");
    add({ x, z });
  }

  const extent = Math.max(RING + 6, ...buildings.map((b) => Math.max(Math.abs(b.rect.x), Math.abs(b.rect.z), Math.abs(b.rect.x + b.rect.w), Math.abs(b.rect.z + b.rect.d)))) + 10;
  const bounds: Rect = { x: -extent, z: -extent, w: extent * 2, d: extent * 2 };

  // Trees where nothing else is.
  const blocked = (p: Point) =>
    buildings.some((b) => p.x >= b.rect.x - 3 && p.x < b.rect.x + b.rect.w + 3 && p.z >= b.rect.z - 3 && p.z < b.rect.z + b.rect.d + 3) ||
    [...paths.values()].some((q) => Math.abs(q.x - p.x) < 3 && Math.abs(q.z - p.z) < 3);
  const rand = seeded(keys.join("|").length * 7919 + keys.length);
  const trees: Point[] = [];
  const target = Math.round((bounds.w * bounds.d) / 260);
  for (let tries = 0; trees.length < target && tries < target * 20; tries++) {
    const p = { x: Math.floor(bounds.x + 2 + rand() * (bounds.w - 4)), z: Math.floor(bounds.z + 2 + rand() * (bounds.d - 4)) };
    if (!blocked(p) && trees.every((t) => Math.abs(t.x - p.x) + Math.abs(t.z - p.z) > 5)) trees.push(p);
  }

  return { buildings, paths: [...paths.values()], trees, bounds, spawn: { x: 0, z: RING + 3, yaw: 0 } };
}

// Stable desk assignment: a villager keeps its desk across updates while it's working.
export function assignSlots<T extends { id: string }>(items: T[], previous: Map<string, number>, count: number): Map<string, number> {
  const next = new Map<string, number>();
  const taken = new Set<number>();
  for (const item of items) {
    const slot = previous.get(item.id);
    if (slot !== undefined && slot < count && !taken.has(slot)) {
      next.set(item.id, slot);
      taken.add(slot);
    }
  }
  let free = 0;
  for (const item of items) {
    if (next.has(item.id)) continue;
    while (taken.has(free)) free++;
    if (free >= count) break;
    next.set(item.id, free);
    taken.add(free);
  }
  return next;
}
