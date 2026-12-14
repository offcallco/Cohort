// The land around the village: hills, lakes, forests and desert, ringed by mountains too steep
// to climb. Pure data from a fixed seed, so it's the same on every load and can be tested.

import type { Point, Rect } from "./layout.ts";

export type Biome = "village" | "plains" | "forest" | "desert" | "mountains";

export type FeatureKind = "oak" | "birch" | "cactus" | "tall_grass" | "flower_red" | "flower_yellow" | "dead_bush";

export interface Feature extends Point {
  kind: FeatureKind;
}

// Water fills a lake up to this height: lake columns lower than it hold water.
export const WATER = -1;
// How far the land reaches past the village before the mountains, give or take.
const BAND = 26;
// How wide the mountain ring is.
const PEAKS = 12;
// Anything this high above where you could be standing can't be climbed (a jump clears 1).
export const CLIFF = 2;

export interface Terrain {
  // Every column that has land, mountains included.
  area: Rect;
  village: Rect;
  // The ground's surface: the top of the highest block in the column.
  height(x: number, z: number): number;
  biome(x: number, z: number): Biome;
  water(x: number, z: number): boolean;
  // Inside the mountains: where people and animals can go.
  walkable(x: number, z: number): boolean;
  features: Feature[];
}

// --- Noise ------------------------------------------------------------------------------------

export function hash(x: number, z: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

// Smooth value noise in [0, 1].
function noise(x: number, z: number, seed: number): number {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const tx = smooth(x - x0);
  const tz = smooth(z - z0);
  const a = hash(x0, z0, seed);
  const b = hash(x0 + 1, z0, seed);
  const c = hash(x0, z0 + 1, seed);
  const d = hash(x0 + 1, z0 + 1, seed);
  return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
}

// Layered noise in roughly [-1, 1].
function fbm(x: number, z: number, seed: number, octaves = 3): number {
  let sum = 0;
  let amp = 1;
  let total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += (noise(x, z, seed + i * 101) * 2 - 1) * amp;
    total += amp;
    amp *= 0.5;
    x *= 2;
    z *= 2;
  }
  return sum / total;
}

// --- Terrain ------------------------------------------------------------------------------------

export function planTerrain(village: Rect, seed = 7): Terrain {
  const cx = village.x + village.w / 2;
  const cz = village.z + village.d / 2;
  const reach = BAND + 6 + PEAKS;
  const area: Rect = { x: village.x - reach, z: village.z - reach, w: village.w + reach * 2, d: village.d + reach * 2 };

  // Distance from the village's edge (0 inside it).
  const outside = (x: number, z: number) => {
    const dx = Math.max(village.x - x, 0, x - (village.x + village.w - 1));
    const dz = Math.max(village.z - z, 0, z - (village.z + village.d - 1));
    return Math.hypot(dx, dz);
  };
  // Where the mountains start, wobbling around the village so the border looks natural.
  const edgeAt = (x: number, z: number) => {
    const angle = Math.atan2(z - cz, x - cx);
    return BAND + 8 * fbm(Math.cos(angle) * 3 + 50, Math.sin(angle) * 3 + 50, seed + 1);
  };

  const size = area.w * area.d;
  const heights = new Int16Array(size);
  const biomes: Biome[] = new Array(size);
  const inside = new Uint8Array(size);
  const index = (x: number, z: number) => (z - area.z) * area.w + (x - area.x);
  const inArea = (x: number, z: number) => x >= area.x && x < area.x + area.w && z >= area.z && z < area.z + area.d;

  for (let z = area.z; z < area.z + area.d; z++) {
    for (let x = area.x; x < area.x + area.w; x++) {
      const i = index(x, z);
      const d = outside(x, z);
      const edge = edgeAt(x, z);
      if (d <= 0) {
        heights[i] = 0;
        biomes[i] = "village";
        inside[i] = 1;
        continue;
      }
      if (d > edge) {
        // Mountains: a ledge well above the foothills, then jagged rock climbing steeply
        // into peaks. Every step up is more than a jump.
        const into = d - edge;
        const rough = (fbm(x / 7, z / 7, seed + 2) + 1) * 6;
        heights[i] = Math.min(30, Math.max(7 + Math.round(into * 1.2), Math.round(4 + into * 2 + rough)));
        biomes[i] = "mountains";
        continue;
      }
      inside[i] = 1;
      // Rolling hills that fade in away from the village.
      let h = Math.round(fbm(x / 30, z / 30, seed + 3) * 3.5 * smooth(clamp01(d / 10)));
      // Lakes, kept away from the village and the mountains.
      const lakeRoom = clamp01((d - 5) / 4) * clamp01((edge - 8 - d) / 4);
      const lake = (noise(x / 18, z / 18, seed + 4) - 0.66) / 0.34;
      if (lake > 0 && lakeRoom > 0) h = Math.min(h, Math.max(-4, Math.round(2 - lake * 14 * lakeRoom)));
      // Foothills climb gently toward the cliffs.
      const foot = d - (edge - 7);
      if (foot > 0) h = Math.max(h, Math.round(foot * 0.6));
      heights[i] = h;
      const b = fbm(x / 70, z / 70, seed + 5, 2);
      biomes[i] = b < -0.28 ? "desert" : b > 0.22 ? "forest" : "plains";
    }
  }

  const height = (x: number, z: number) => (inArea(x, z) ? heights[index(x, z)]! : 0);
  const biome = (x: number, z: number): Biome => (inArea(x, z) ? biomes[index(x, z)]! : "mountains");
  const water = (x: number, z: number) => inArea(x, z) && heights[index(x, z)]! < WATER;
  const walkable = (x: number, z: number) => inArea(x, z) && inside[index(x, z)] === 1;

  // Trees and plants, by biome. The village plans its own trees.
  const features: Feature[] = [];
  const trees = new Set<string>();
  const nearTree = (x: number, z: number) => {
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) if (trees.has(`${x + dx},${z + dz}`)) return true;
    return false;
  };
  for (let z = area.z; z < area.z + area.d; z++) {
    for (let x = area.x; x < area.x + area.w; x++) {
      const kind = biome(x, z);
      if (kind === "village" || kind === "mountains" || !walkable(x, z)) continue;
      const h = height(x, z);
      if (h < 0 || shore(x, z)) continue;
      // Keep the foot of the cliffs clear.
      if (outside(x, z) > edgeAt(x, z) - 3) continue;
      const r = hash(x, z, seed + 6);
      const pick = hash(x, z, seed + 8);
      const tree = (chance: number) => r < chance && !nearTree(x, z) && level(x, z);
      if (kind === "forest") {
        if (tree(0.09)) {
          features.push({ x, z, kind: pick < 0.6 ? "oak" : "birch" });
          trees.add(`${x},${z}`);
        } else if (r > 0.75) features.push({ x, z, kind: "tall_grass" });
        else if (r > 0.72) features.push({ x, z, kind: pick < 0.5 ? "flower_red" : "flower_yellow" });
      } else if (kind === "plains") {
        if (tree(0.008)) {
          features.push({ x, z, kind: "oak" });
          trees.add(`${x},${z}`);
        } else if (r > 0.86) features.push({ x, z, kind: "tall_grass" });
        else if (r > 0.83) features.push({ x, z, kind: pick < 0.5 ? "flower_red" : "flower_yellow" });
      } else if (kind === "desert") {
        if (r < 0.008 && !nearTree(x, z)) {
          features.push({ x, z, kind: "cactus" });
          trees.add(`${x},${z}`);
        } else if (r > 0.985) features.push({ x, z, kind: "dead_bush" });
      }
    }
  }

  // Sand at the water's edge.
  function shore(x: number, z: number) {
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (water(x + dx, z + dz)) return true;
    return false;
  }
  // Trees only on flat-ish ground, so trunks don't hang over a step.
  function level(x: number, z: number) {
    const h = height(x, z);
    return [height(x + 1, z), height(x - 1, z), height(x, z + 1), height(x, z - 1)].every((n) => n >= h);
  }

  return { area, village, height, biome, water, walkable, features };
}

// What the top block of a column is made of.
export function surface(t: Terrain, x: number, z: number): "grass" | "sand" | "rock" | "snow" {
  const kind = t.biome(x, z);
  const h = t.height(x, z);
  // Bare rock, with snow on the peaks.
  if (kind === "mountains") return h >= 21 ? "snow" : "rock";
  if (kind === "desert" || h < 0) return "sand";
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (t.water(x + dx, z + dz)) return "sand";
  return "grass";
}
