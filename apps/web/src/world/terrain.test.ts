import { describe, expect, it } from "vitest";
import { planVillage } from "./layout.ts";
import { CLIFF, planTerrain, surface, WATER, type Terrain } from "./terrain.ts";

const village = planVillage(["acme/api", "acme/web", "internal/tools"]).bounds;
const terrain = planTerrain(village);

const columns = (t: Terrain) => {
  const out: { x: number; z: number }[] = [];
  for (let z = t.area.z; z < t.area.z + t.area.d; z++) for (let x = t.area.x; x < t.area.x + t.area.w; x++) out.push({ x, z });
  return out;
};
const neighbors = (x: number, z: number) => [
  { x: x + 1, z },
  { x: x - 1, z },
  { x, z: z + 1 },
  { x, z: z - 1 },
];

describe("planTerrain", () => {
  it("is the same every time", () => {
    const again = planTerrain(village);
    expect(columns(again).every(({ x, z }) => again.height(x, z) === terrain.height(x, z))).toBe(true);
    expect(again.features).toEqual(terrain.features);
  });

  it("keeps the village flat", () => {
    for (let z = village.z; z < village.z + village.d; z++)
      for (let x = village.x; x < village.x + village.w; x++) {
        expect(terrain.height(x, z)).toBe(0);
        expect(terrain.walkable(x, z)).toBe(true);
      }
  });

  it("rings the land with cliffs too high to climb", () => {
    let edges = 0;
    for (const { x, z } of columns(terrain)) {
      if (!terrain.walkable(x, z)) continue;
      // Nothing walkable reaches the edge of the world.
      expect(x > terrain.area.x && x < terrain.area.x + terrain.area.w - 1 && z > terrain.area.z && z < terrain.area.z + terrain.area.d - 1).toBe(true);
      for (const n of neighbors(x, z)) {
        if (terrain.walkable(n.x, n.z)) continue;
        edges++;
        expect(terrain.height(n.x, n.z) - terrain.height(x, z)).toBeGreaterThan(CLIFF);
      }
    }
    expect(edges).toBeGreaterThan(100);
  });

  it("lets you walk almost everywhere from the village without climbing more than a block", () => {
    const key = (x: number, z: number) => `${x},${z}`;
    const seen = new Set([key(0, 0)]);
    const queue = [{ x: 0, z: 0 }];
    while (queue.length) {
      const { x, z } = queue.pop()!;
      for (const n of neighbors(x, z)) {
        if (seen.has(key(n.x, n.z)) || !terrain.walkable(n.x, n.z)) continue;
        if (terrain.height(n.x, n.z) - terrain.height(x, z) > 1) continue;
        seen.add(key(n.x, n.z));
        queue.push(n);
      }
    }
    const walkable = columns(terrain).filter(({ x, z }) => terrain.walkable(x, z)).length;
    expect(seen.size / walkable).toBeGreaterThan(0.95);
  });

  it("has lakes, forests, fields and desert", () => {
    const all = columns(terrain);
    expect(all.filter(({ x, z }) => terrain.water(x, z)).length).toBeGreaterThan(20);
    const biomes = new Set(all.map(({ x, z }) => terrain.biome(x, z)));
    expect([...biomes].sort()).toEqual(["desert", "forest", "mountains", "plains", "village"]);
    const kinds = new Set(terrain.features.map((f) => f.kind));
    for (const kind of ["oak", "birch", "cactus", "tall_grass", "flower_red"]) expect(kinds).toContain(kind);
    expect(all.some(({ x, z }) => surface(terrain, x, z) === "snow")).toBe(true);
  });

  it("keeps trees and plants on dry land, out of the village", () => {
    for (const f of terrain.features) {
      expect(terrain.water(f.x, f.z)).toBe(false);
      expect(terrain.height(f.x, f.z)).toBeGreaterThanOrEqual(0);
      expect(terrain.biome(f.x, f.z)).not.toBe("village");
      expect(terrain.walkable(f.x, f.z)).toBe(true);
    }
  });

  it("keeps lake shores gentle enough to wade out", () => {
    for (const { x, z } of columns(terrain)) {
      if (!terrain.water(x, z)) continue;
      expect(terrain.height(x, z)).toBeGreaterThanOrEqual(-4);
      expect(terrain.height(x, z)).toBeLessThan(WATER);
    }
  });
});
