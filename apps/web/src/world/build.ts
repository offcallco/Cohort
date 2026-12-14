import type { BuildingPlan, VillagePlan } from "./layout.ts";
import { hash, surface, WATER, type Feature, type Terrain } from "./terrain.ts";
import { Voxels } from "./voxels.ts";

const WALL = 4; // wall height in blocks; the roof sits on top

// Turns the village plan and the land around it into blocks.
export function buildWorld(plan: VillagePlan, terrain: Terrain, alarms: Set<string>): Voxels {
  const v = new Voxels();
  land(v, terrain);
  for (const p of plan.paths) v.set(p.x, -1, p.z, "path");
  for (const b of plan.buildings) {
    if (b.kind === "jeb") hall(v, b);
    else if (b.kind === "lot") lot(v, b);
    else house(v, b, alarms.has(b.key));
  }
  for (const t of plan.trees) tree(v, t.x, 0, t.z, (t.x * 7 + t.z * 13) % 4 === 0 ? "birch" : "oak");
  for (const f of terrain.features) feature(v, f, terrain.height(f.x, f.z));
  villageFlowers(v, terrain);
  return v;
}

// The ground, column by column: the top block, and the blocks below it that show on a slope.
function land(v: Voxels, t: Terrain) {
  const { area } = t;
  for (let z = area.z; z < area.z + area.d; z++) {
    for (let x = area.x; x < area.x + area.w; x++) {
      const h = t.height(x, z);
      const top = surface(t, x, z);
      v.set(x, h - 1, z, top);
      const low = Math.min(h, t.height(x + 1, z), t.height(x - 1, z), t.height(x, z + 1), t.height(x, z - 1));
      for (let y = h - 2; y >= low - 1; y--) {
        const deep = y < h - 4;
        v.set(x, y, z, top === "rock" || top === "snow" || deep ? "rock" : top === "sand" ? "sand" : "dirt");
      }
      for (let y = h; y < WATER; y++) v.set(x, y, z, "water");
    }
  }
}

function feature(v: Voxels, f: Feature, ground: number) {
  if (f.kind === "oak" || f.kind === "birch") tree(v, f.x, ground, f.z, f.kind);
  else if (f.kind === "cactus") v.fill(f.x, ground, f.z, f.x, ground + Math.floor(hash(f.x, f.z, 3) * 3), f.z, "cactus");
  else v.set(f.x, ground, f.z, f.kind);
}

// Grass and flowers on the village green, off the paths and away from doors.
function villageFlowers(v: Voxels, t: Terrain) {
  const { village } = t;
  for (let z = village.z; z < village.z + village.d; z++)
    for (let x = village.x; x < village.x + village.w; x++) {
      if (v.get(x, -1, z) !== "grass" || v.get(x, 0, z)) continue;
      const r = hash(x, z, 41);
      if (r < 0.05) v.set(x, 0, z, "tall_grass");
      else if (r < 0.062) v.set(x, 0, z, r < 0.056 ? "flower_red" : "flower_yellow");
    }
}

// An empty plot waiting for a new repo: cleared ground, a fence, scaffolding and a stack of planks.
function lot(v: Voxels, b: BuildingPlan) {
  const { x, z, w, d } = b.rect;
  const x1 = x + w - 1;
  const z1 = z + d - 1;
  v.fill(x, -1, z, x1, -1, z1, "dirt");
  for (let i = x; i <= x1; i++) {
    v.set(i, 0, z, "planks");
    v.set(i, 0, z1, "planks");
  }
  for (let j = z; j <= z1; j++) {
    v.set(x, 0, j, "planks");
    v.set(x1, 0, j, "planks");
  }
  for (const [cx, cz] of [
    [x, z],
    [x1, z],
    [x, z1],
    [x1, z1],
  ] as const)
    v.fill(cx, 0, cz, cx, 2, cz, "log");
  // A wide gap in the fence at the front.
  v.set(b.door.x, 0, b.door.z, null);
  v.set(b.doorstep.x, -1, b.doorstep.z, "path");
  const cx = b.center.x;
  const cz = b.center.z;
  v.fill(cx - 1, 0, cz, cx + 1, 0, cz, "planks");
  v.set(cx, 1, cz, "planks");
  v.set(cx + 2, 0, cz + 1, "stone");
}

function walls(v: Voxels, b: BuildingPlan, wall: "planks" | "bookshelf") {
  const { x, z, w, d } = b.rect;
  const x1 = x + w - 1;
  const z1 = z + d - 1;
  for (let y = 0; y < WALL; y++) {
    for (let i = x; i <= x1; i++) {
      v.set(i, y, z, wall);
      v.set(i, y, z1, wall);
    }
    for (let j = z; j <= z1; j++) {
      v.set(x, y, j, wall);
      v.set(x1, y, j, wall);
    }
  }
  // Log posts at the corners.
  for (const [cx, cz] of [
    [x, z],
    [x1, z],
    [x, z1],
    [x1, z1],
  ] as const)
    v.fill(cx, 0, cz, cx, WALL - 1, cz, "log");
  // The door: two blocks tall.
  v.set(b.door.x, 0, b.door.z, null);
  v.set(b.door.x, 1, b.door.z, null);
}

function roof(v: Voxels, b: BuildingPlan, block: "stone" | "planks") {
  const { x, z, w, d } = b.rect;
  v.fill(x - 1, WALL, z - 1, x + w, WALL, z + d, block);
  // Lamps set into the ceiling.
  for (let i = x + 2; i < x + w - 2; i += 4) for (let j = z + 2; j < z + d - 2; j += 4) v.set(i, WALL, j, "lamp");
}

function house(v: Voxels, b: BuildingPlan, alarm: boolean) {
  const { x, z, w, d } = b.rect;
  v.fill(x, -1, z, x + w - 1, -1, z + d - 1, "planks");
  walls(v, b, "planks");
  // Windows on every wall, skipping corners and the door.
  for (let i = x + 2; i < x + w - 2; i += 3)
    for (const j of [z, z + d - 1]) if (!(i === b.door.x && j === b.door.z)) v.fill(i, 1, j, i, 2, j, "glass");
  for (let j = z + 2; j < z + d - 2; j += 3)
    for (const i of [x, x + w - 1]) if (!(i === b.door.x && j === b.door.z)) v.fill(i, 1, j, i, 2, j, "glass");
  v.set(b.door.x, 0, b.door.z, null);
  v.set(b.door.x, 1, b.door.z, null);
  roof(v, b, "stone");
  for (const { desk } of b.desks) v.set(desk.x, 0, desk.z, "desk");
  if (alarm) {
    const cx = x + Math.floor(w / 2);
    const cz = z + Math.floor(d / 2);
    v.fill(cx, WALL + 1, cz, cx, WALL + 2, cz, "alarm");
  }
}

function hall(v: Voxels, b: BuildingPlan) {
  const { x, z, w, d } = b.rect;
  // A wool carpet with a red border.
  v.fill(x, -1, z, x + w - 1, -1, z + d - 1, "wool_red");
  v.fill(x + 2, -1, z + 2, x + w - 3, -1, z + d - 3, "wool_white");
  walls(v, b, "bookshelf");
  roof(v, b, "planks");
  // A lectern-ish block where plans get written down, behind Jeb as you walk in.
  const away = { x: Math.sign(b.center.x - b.door.x), z: Math.sign(b.center.z - b.door.z) };
  const along = Math.abs(b.center.x - b.door.x) > Math.abs(b.center.z - b.door.z) ? { x: away.x, z: 0 } : { x: 0, z: away.z };
  v.set(b.center.x + along.x * 3, 0, b.center.z + along.z * 3, "planks");
}

function tree(v: Voxels, x: number, ground: number, z: number, kind: "oak" | "birch") {
  const height = (kind === "birch" ? 5 : 4) + ((x * 31 + z * 17) & 1);
  const top = ground + height;
  v.fill(x, ground, z, x, top - 1, z, kind === "birch" ? "birch_log" : "log");
  const leaves = kind === "birch" ? "birch_leaves" : "leaves";
  for (let dx = -2; dx <= 2; dx++)
    for (let dz = -2; dz <= 2; dz++)
      for (let dy = top - 2; dy <= top + 1; dy++) {
        const r = Math.abs(dx) + Math.abs(dz) + Math.max(0, dy - top) * 2;
        if (r <= 3 && !(dx === 0 && dz === 0 && dy < top) && !v.get(x + dx, dy, z + dz)) v.set(x + dx, dy, z + dz, leaves);
      }
}
