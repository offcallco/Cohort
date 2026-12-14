import * as THREE from "three";
import { texture, type TextureName } from "./textures.ts";

export type Block =
  | "grass"
  | "dirt"
  | "path"
  | "stone"
  | "planks"
  | "log"
  | "leaves"
  | "glass"
  | "bookshelf"
  | "wool_white"
  | "wool_red"
  | "wool_blue"
  | "lamp"
  | "alarm"
  | "desk"
  | "sand"
  | "rock"
  | "snow"
  | "birch_log"
  | "birch_leaves"
  | "cactus"
  | "water"
  | "tall_grass"
  | "flower_red"
  | "flower_yellow"
  | "dead_bush";

// Textures per face, in three.js box order: +x, -x, +y, -y, +z, -z.
const FACES: Record<Block, TextureName | [TextureName, TextureName, TextureName]> = {
  grass: ["grass_side", "grass_top", "dirt"],
  dirt: "dirt",
  path: ["dirt", "path", "dirt"],
  stone: "stone",
  planks: "planks",
  log: ["log", "log_top", "log_top"],
  leaves: "leaves",
  glass: "glass",
  bookshelf: ["bookshelf", "planks", "planks"],
  wool_white: "wool_white",
  wool_red: "wool_red",
  wool_blue: "wool_blue",
  lamp: "lamp",
  alarm: "alarm",
  desk: "desk",
  sand: "sand",
  rock: "rock",
  snow: ["snow_side", "snow", "rock"],
  birch_log: ["birch_log", "log_top", "log_top"],
  birch_leaves: "birch_leaves",
  cactus: ["cactus", "cactus_top", "cactus_top"],
  water: "water",
  tall_grass: "tall_grass",
  flower_red: "flower_red",
  flower_yellow: "flower_yellow",
  dead_bush: "dead_bush",
};

const GLOWING = new Set<Block>(["lamp", "alarm"]);
// Plants are drawn as two crossed pictures, and you walk through them.
const PLANTS = new Set<Block>(["tall_grass", "flower_red", "flower_yellow", "dead_bush"]);
const SEE_THROUGH = new Set<Block>(["glass", "leaves", "birch_leaves", "water", "cactus", ...PLANTS]);
const PASSABLE = new Set<Block>(["water", ...PLANTS]);
const LEAVES = new Set<Block>(["leaves", "birch_leaves"]);
const NATURAL = new Set<Block>(["grass", "dirt", "sand", "rock", "snow", "leaves", "birch_leaves"]);

function materials(block: Block): THREE.Material | THREE.Material[] {
  if (PLANTS.has(block)) return new THREE.MeshLambertMaterial({ map: texture(FACES[block] as TextureName), alphaTest: 0.5, side: THREE.DoubleSide });
  if (block === "water") {
    return new THREE.MeshLambertMaterial({ map: texture("water"), transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide });
  }
  const spec = FACES[block];
  const [side, top, bottom] = Array.isArray(spec) ? spec : [spec, spec, spec];
  const make = (name: TextureName) =>
    new THREE.MeshLambertMaterial({
      map: texture(name),
      transparent: block === "glass" || LEAVES.has(block),
      alphaTest: LEAVES.has(block) ? 0.1 : 0,
      depthWrite: block !== "glass",
      emissive: GLOWING.has(block) ? new THREE.Color(block === "alarm" ? "#ff3020" : "#ffcc55") : new THREE.Color(0),
      emissiveIntensity: GLOWING.has(block) ? 0.6 : 0,
    });
  const s = make(side);
  return [s, s, make(top), make(bottom), s, s];
}

const key = (x: number, y: number, z: number) => `${x},${y},${z}`;

// A sparse block world. Block (x, y, z) fills the unit cube from (x, y, z) to (x+1, y+1, z+1);
// the ground's top surface is at y = 0.
export class Voxels {
  private readonly blocks = new Map<string, Block>();

  set(x: number, y: number, z: number, block: Block | null) {
    if (block) this.blocks.set(key(x, y, z), block);
    else this.blocks.delete(key(x, y, z));
  }

  get(x: number, y: number, z: number): Block | undefined {
    return this.blocks.get(key(x, y, z));
  }

  // Blocks are solid to walk into, glass and leaves included; water and plants aren't.
  solid(x: number, y: number, z: number) {
    const block = this.blocks.get(key(Math.floor(x), Math.floor(y), Math.floor(z)));
    return block !== undefined && !PASSABLE.has(block);
  }

  water(x: number, y: number, z: number) {
    return this.blocks.get(key(Math.floor(x), Math.floor(y), Math.floor(z))) === "water";
  }

  fill(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, block: Block | null) {
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++)
      for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++)
        for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) this.set(x, y, z, block);
  }

  // One instanced mesh per block type. Blocks hidden on all six sides are skipped.
  build(): THREE.Group {
    const group = new THREE.Group();
    const byType = new Map<Block, [number, number, number][]>();
    for (const [k, block] of this.blocks) {
      const [x, y, z] = k.split(",").map(Number) as [number, number, number];
      const hidden =
        !SEE_THROUGH.has(block) &&
        [
          [1, 0, 0],
          [-1, 0, 0],
          [0, 1, 0],
          [0, -1, 0],
          [0, 0, 1],
          [0, 0, -1],
        ].every(([dx, dy, dz]) => {
          const n = this.get(x + dx!, y + dy!, z + dz!);
          return n !== undefined && !SEE_THROUGH.has(n);
        });
      if (hidden) continue;
      // Only the top of a body of water is drawn.
      if (block === "water" && this.get(x, y + 1, z) === "water") continue;
      const list = byType.get(block) ?? [];
      list.push([x, y, z]);
      byType.set(block, list);
    }
    const box = new THREE.BoxGeometry(1, 1, 1);
    const cactus = new THREE.BoxGeometry(0.875, 1, 0.875);
    // Water's surface sits a little below the block's top, like a full bucket.
    const water = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0.38, 0);
    const plant = crossed();
    const matrix = new THREE.Matrix4();
    const tint = new THREE.Color();
    for (const [block, cells] of byType) {
      const geometry = PLANTS.has(block) ? plant : block === "water" ? water : block === "cactus" ? cactus : box;
      const mesh = new THREE.InstancedMesh(geometry, materials(block), cells.length);
      cells.forEach(([x, y, z], i) => {
        mesh.setMatrixAt(i, matrix.makeTranslation(x + 0.5, y + 0.5, z + 0.5));
        // Natural blocks vary a little, so big slopes and cliffs don't look flat. Rock also
        // lightens with height, which shows the layers of a mountain.
        if (NATURAL.has(block)) {
          const jitter = 0.92 + ((Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0) / 4294967296 * 0.12;
          const height = block === "rock" ? 0.78 + Math.min(1, Math.max(0, y / 26)) * 0.3 : 1;
          tint.setScalar(Math.min(1.1, jitter * height));
          mesh.setColorAt(i, tint);
        }
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.renderOrder = block === "water" ? 2 : block === "glass" ? 1 : 0;
      group.add(mesh);
    }
    return group;
  }
}

// Two pictures crossed in an X, centered in a block: grass, flowers, bushes.
function crossed(): THREE.BufferGeometry {
  const h = 0.45;
  const positions = [
    // One diagonal...
    -h, -0.5, -h, h, -0.5, h, h, 0.4, h, -h, -0.5, -h, h, 0.4, h, -h, 0.4, -h,
    // ...and the other.
    -h, -0.5, h, h, -0.5, -h, h, 0.4, -h, -h, -0.5, h, h, 0.4, -h, -h, 0.4, h,
  ];
  const uv = [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  return geometry;
}
