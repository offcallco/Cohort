import * as THREE from "three";

// Block textures, drawn in code at 16×16 pixels from a seeded random generator, so they're
// original, tiny, and identical on every load.

const SIZE = 16;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

type Painter = (px: (x: number, y: number, color: string) => void, rand: () => number) => void;

const shade = (hex: string, amount: number) => {
  const c = new THREE.Color(hex);
  c.offsetHSL(0, 0, amount);
  return `#${c.getHexString()}`;
};

// Fills every pixel with `base`, varied by up to ±`spread` lightness.
const noise =
  (base: string, spread: number): Painter =>
  (px, rand) => {
    for (let x = 0; x < SIZE; x++) for (let y = 0; y < SIZE; y++) px(x, y, shade(base, (rand() - 0.5) * spread));
  };

const PAINTERS: Record<string, Painter> = {
  grass_top: noise("#5f9e3a", 0.12),
  grass_side: (px, rand) => {
    noise("#7a5636", 0.1)(px, rand);
    for (let x = 0; x < SIZE; x++) {
      const depth = 3 + Math.floor(rand() * 3);
      for (let y = 0; y < depth; y++) px(x, y, shade("#5f9e3a", (rand() - 0.5) * 0.12));
    }
  },
  dirt: noise("#7a5636", 0.1),
  path: (px, rand) => {
    noise("#a88a52", 0.08)(px, rand);
    for (let i = 0; i < 10; i++) px(Math.floor(rand() * SIZE), Math.floor(rand() * SIZE), "#8b7044");
  },
  stone: (px, rand) => {
    noise("#8a8a8a", 0.12)(px, rand);
    // Cobble outlines.
    for (let i = 0; i < 7; i++) {
      const cx = Math.floor(rand() * SIZE);
      const cy = Math.floor(rand() * SIZE);
      const r = 2 + Math.floor(rand() * 3);
      for (let a = 0; a < 24; a++) {
        const x = Math.round(cx + Math.cos((a / 24) * Math.PI * 2) * r);
        const y = Math.round(cy + Math.sin((a / 24) * Math.PI * 2) * r);
        if (x >= 0 && y >= 0 && x < SIZE && y < SIZE) px(x, y, "#6b6b6b");
      }
    }
  },
  planks: (px, rand) => {
    noise("#b08850", 0.08)(px, rand);
    for (let y = 0; y < SIZE; y += 4) for (let x = 0; x < SIZE; x++) px(x, y, "#8a6a3c");
    for (let row = 0; row < 4; row++) {
      const seam = (row * 7 + 3) % SIZE;
      for (let y = row * 4; y < row * 4 + 4; y++) px(seam, y, "#8a6a3c");
    }
  },
  log: (px, rand) => {
    noise("#6b4f2e", 0.08)(px, rand);
    for (let x = 1; x < SIZE; x += 3) for (let y = 0; y < SIZE; y++) if (rand() > 0.3) px(x, y, "#563f24");
  },
  log_top: (px, rand) => {
    noise("#b08850", 0.06)(px, rand);
    for (let r = 2; r < 8; r += 2)
      for (let a = 0; a < 40; a++) px(Math.round(7.5 + Math.cos(a) * r), Math.round(7.5 + Math.sin(a) * r), "#8a6a3c");
    for (let i = 0; i < SIZE; i++) {
      px(i, 0, "#6b4f2e");
      px(i, 15, "#6b4f2e");
      px(0, i, "#6b4f2e");
      px(15, i, "#6b4f2e");
    }
  },
  leaves: (px, rand) => {
    for (let x = 0; x < SIZE; x++)
      for (let y = 0; y < SIZE; y++) px(x, y, rand() > 0.15 ? shade("#3f7a2a", (rand() - 0.5) * 0.2) : "#2d5a1e");
  },
  glass: (px) => {
    for (let x = 0; x < SIZE; x++) for (let y = 0; y < SIZE; y++) px(x, y, "rgba(200,230,255,0.25)");
    for (let i = 0; i < SIZE; i++) {
      px(i, 0, "#dfefff");
      px(i, 15, "#dfefff");
      px(0, i, "#dfefff");
      px(15, i, "#dfefff");
    }
    for (let i = 3; i < 7; i++) px(i, 13 - i, "#ffffff");
  },
  bookshelf: (px, rand) => {
    noise("#b08850", 0.06)(px, rand);
    const colors = ["#8c2f2f", "#2f5a8c", "#3d7a3d", "#8c7a2f", "#5a2f8c"];
    for (const shelfY of [1, 9]) {
      for (let x = 1; x < SIZE - 1; ) {
        const w = 1 + Math.floor(rand() * 2);
        const color = colors[Math.floor(rand() * colors.length)]!;
        for (let dx = 0; dx < w && x + dx < SIZE - 1; dx++) for (let y = shelfY; y < shelfY + 6; y++) px(x + dx, y, shade(color, (rand() - 0.5) * 0.1));
        x += w;
      }
      for (let x = 0; x < SIZE; x++) px(x, shelfY + 6, "#8a6a3c");
    }
  },
  wool_white: noise("#e8e8e8", 0.05),
  wool_red: noise("#b03a2e", 0.06),
  wool_blue: noise("#3b5bb0", 0.06),
  lamp: (px, rand) => {
    noise("#f2c14e", 0.1)(px, rand);
    for (let i = 0; i < SIZE; i++) {
      px(i, 0, "#8a5a1e");
      px(i, 15, "#8a5a1e");
      px(0, i, "#8a5a1e");
      px(15, i, "#8a5a1e");
    }
  },
  alarm: (px, rand) => {
    noise("#e0433a", 0.1)(px, rand);
    for (let i = 0; i < SIZE; i++) {
      px(i, 0, "#7a1e18");
      px(i, 15, "#7a1e18");
    }
  },
  desk: (px, rand) => {
    noise("#9c7342", 0.06)(px, rand);
    for (let i = 0; i < SIZE; i++) px(i, 0, "#6b4f2e");
  },
  sand: noise("#dccf95", 0.07),
  // Natural rock: speckled, with darker bands like layers of stone.
  rock: (px, rand) => {
    noise("#8f8f8c", 0.1)(px, rand);
    for (const band of [3, 9, 14]) {
      let y = band;
      for (let x = 0; x < SIZE; x++) {
        if (rand() < 0.25) y = Math.max(0, Math.min(SIZE - 1, y + (rand() < 0.5 ? -1 : 1)));
        px(x, y, shade("#6e6e6b", (rand() - 0.5) * 0.06));
      }
    }
    for (let i = 0; i < 6; i++) px(Math.floor(rand() * SIZE), Math.floor(rand() * SIZE), "#a9a9a4");
  },
  snow: noise("#f4f8fb", 0.04),
  snow_side: (px, rand) => {
    noise("#8f8f8c", 0.1)(px, rand);
    for (let x = 0; x < SIZE; x++) {
      const depth = 3 + Math.floor(rand() * 3);
      for (let y = 0; y < depth; y++) px(x, y, shade("#f4f8fb", (rand() - 0.5) * 0.05));
    }
  },
  birch_log: (px, rand) => {
    noise("#e6e2d6", 0.05)(px, rand);
    // Dark streaks across the bark.
    for (let i = 0; i < 9; i++) {
      const y = Math.floor(rand() * SIZE);
      const x = Math.floor(rand() * (SIZE - 4));
      const w = 2 + Math.floor(rand() * 3);
      for (let dx = 0; dx < w; dx++) px(x + dx, y, "#3a3a34");
    }
  },
  birch_leaves: (px, rand) => {
    for (let x = 0; x < SIZE; x++)
      for (let y = 0; y < SIZE; y++) px(x, y, rand() > 0.15 ? shade("#6a9a3c", (rand() - 0.5) * 0.18) : "#4f7a2a");
  },
  cactus: (px, rand) => {
    noise("#4f8a2e", 0.06)(px, rand);
    for (let x = 1; x < SIZE; x += 4) for (let y = 0; y < SIZE; y++) px(x, y, "#3c6e22");
    for (let i = 0; i < 8; i++) px(Math.floor(rand() * SIZE), Math.floor(rand() * SIZE), "#e8e0b0");
  },
  cactus_top: (px, rand) => {
    noise("#5c9a36", 0.06)(px, rand);
    for (let i = 3; i < 13; i++) {
      px(i, 3, "#3c6e22");
      px(i, 12, "#3c6e22");
      px(3, i, "#3c6e22");
      px(12, i, "#3c6e22");
    }
  },
  water: (px, rand) => {
    for (let x = 0; x < SIZE; x++) for (let y = 0; y < SIZE; y++) px(x, y, shade("#3d6fd6", (rand() - 0.5) * 0.08));
    // Ripples.
    for (let i = 0; i < 6; i++) {
      const y = Math.floor(rand() * SIZE);
      const x = Math.floor(rand() * (SIZE - 5));
      for (let dx = 0; dx < 4; dx++) px(x + dx, y, "#6f9cf0");
    }
  },
  // Plants: drawn on a clear background, shown as two crossed pictures.
  tall_grass: (px, rand) => {
    for (let blade = 0; blade < 7; blade++) {
      const x0 = 1 + Math.floor(rand() * 14);
      const top = 3 + Math.floor(rand() * 8);
      const lean = rand() < 0.5 ? -1 : 1;
      for (let y = SIZE - 1; y >= top; y--) {
        const x = x0 + (y < top + 3 ? lean : 0);
        if (x >= 0 && x < SIZE) px(x, y, shade("#5f9e3a", (rand() - 0.5) * 0.2));
      }
    }
  },
  flower_red: (px, rand) => flower(px, rand, "#d8352a", "#f2d23a"),
  flower_yellow: (px, rand) => flower(px, rand, "#f2d23a", "#c98a1a"),
  dead_bush: (px, rand) => {
    const twig = (x: number, y: number, dx: number, len: number) => {
      for (let i = 0; i < len; i++) {
        const tx = x + Math.round(dx * i);
        if (tx >= 0 && tx < SIZE && y - i >= 0) px(tx, y - i, rand() < 0.5 ? "#8a6236" : "#6b4a28");
      }
    };
    twig(8, 15, 0, 8);
    twig(8, 12, -0.7, 7);
    twig(8, 11, 0.8, 7);
    twig(8, 14, 0.4, 5);
  },
};

function flower(px: (x: number, y: number, color: string) => void, rand: () => number, petal: string, middle: string) {
  for (let y = 8; y < SIZE; y++) px(7 + (y % 3 === 0 ? 1 : 0), y, shade("#3f7a2a", (rand() - 0.5) * 0.1));
  px(6, 12, "#3f7a2a");
  px(5, 11, "#3f7a2a");
  for (const [dx, dy] of [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
    [-1, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
  ] as const)
    px(7 + dx, 6 + dy, shade(petal, (rand() - 0.5) * 0.1));
  px(7, 4, petal);
  px(7, 8, petal);
  px(5, 6, petal);
  px(9, 6, petal);
  px(7, 6, middle);
}

export type TextureName = keyof typeof PAINTERS;

const cache = new Map<string, THREE.CanvasTexture>();

export function texture(name: TextureName): THREE.CanvasTexture {
  const hit = cache.get(name);
  if (hit) return hit;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext("2d")!;
  const seed = [...name].reduce((n, c) => n * 31 + c.charCodeAt(0), 7);
  PAINTERS[name]!(
    (x, y, color) => {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, 1, 1);
    },
    rng(seed),
  );
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(name, tex);
  return tex;
}

// A flat-colored pixel-art texture for characters, from a list of rows of palette keys.
export function pixelArt(rows: string[], palette: Record<string, string>): THREE.CanvasTexture {
  const key = `art:${rows.join("|")}:${JSON.stringify(palette)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement("canvas");
  canvas.width = rows[0]!.length;
  canvas.height = rows.length;
  const ctx = canvas.getContext("2d")!;
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      const color = palette[ch];
      if (!color) return;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, 1, 1);
    }),
  );
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}
