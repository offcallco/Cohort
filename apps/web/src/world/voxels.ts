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
  | "desk";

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
};

const GLOWING = new Set<Block>(["lamp", "alarm"]);
const SEE_THROUGH = new Set<Block>(["glass", "leaves"]);

function materials(block: Block): THREE.Material[] {
  const spec = FACES[block];
  const [side, top, bottom] = Array.isArray(spec) ? spec : [spec, spec, spec];
  const make = (name: TextureName) =>
    new THREE.MeshLambertMaterial({
      map: texture(name),
      transparent: SEE_THROUGH.has(block),
      alphaTest: block === "leaves" ? 0.1 : 0,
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

  // Every block is solid to walk into, glass and leaves included.
  solid(x: number, y: number, z: number) {
    return this.blocks.has(key(Math.floor(x), Math.floor(y), Math.floor(z)));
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
      const list = byType.get(block) ?? [];
      list.push([x, y, z]);
      byType.set(block, list);
    }
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const matrix = new THREE.Matrix4();
    for (const [block, cells] of byType) {
      const mesh = new THREE.InstancedMesh(geometry, materials(block), cells.length);
      cells.forEach(([x, y, z], i) => mesh.setMatrixAt(i, matrix.makeTranslation(x + 0.5, y + 0.5, z + 0.5)));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.renderOrder = block === "glass" ? 1 : 0;
      group.add(mesh);
    }
    return group;
  }
}
