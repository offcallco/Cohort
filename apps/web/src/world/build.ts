import type { BuildingPlan, VillagePlan } from "./layout.ts";
import { Voxels } from "./voxels.ts";

const WALL = 4; // wall height in blocks; the roof sits on top

// Turns the village plan into blocks.
export function buildVillage(plan: VillagePlan, alarms: Set<string>): Voxels {
  const v = new Voxels();
  const { bounds } = plan;
  v.fill(bounds.x, -1, bounds.z, bounds.x + bounds.w, -1, bounds.z + bounds.d, "grass");
  for (const p of plan.paths) v.set(p.x, -1, p.z, "path");
  for (const b of plan.buildings) {
    if (b.kind === "jeb") hall(v, b);
    else house(v, b, alarms.has(b.key));
  }
  for (const t of plan.trees) tree(v, t.x, t.z);
  return v;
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

function tree(v: Voxels, x: number, z: number) {
  const height = 4 + ((x * 31 + z * 17) & 1);
  v.fill(x, 0, z, x, height - 1, z, "log");
  for (let dx = -2; dx <= 2; dx++)
    for (let dz = -2; dz <= 2; dz++)
      for (let dy = height - 2; dy <= height + 1; dy++) {
        const r = Math.abs(dx) + Math.abs(dz) + Math.max(0, dy - height) * 2;
        if (r <= 3 && !(dx === 0 && dz === 0 && dy < height)) v.set(x + dx, dy, z + dz, "leaves");
      }
}
