import * as THREE from "three";
import { Label } from "./labels.ts";
import { pixelArt, texture } from "./textures.ts";

// Harmless animals that wander the countryside. Click one and it says hello.

export type MobKind = "sheep" | "pig" | "chicken";

export const SOUNDS: Record<MobKind, string> = { sheep: "Baa!", pig: "Oink.", chicken: "Bawk!" };

const box = (w: number, h: number, d: number, material: THREE.Material | THREE.Material[]) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
const lambert = (color: string) => new THREE.MeshLambertMaterial({ color });

const FACES: Record<MobKind, THREE.Texture> = {
  sheep: pixelArt(["gggggggg", "gggggggg", "gwkggwkg", "gggggggg", "gggggggg", "ggpppggg", "gggggggg", "gggggggg"], {
    g: "#cfc6ba",
    w: "#ffffff",
    k: "#222222",
    p: "#b88080",
  }),
  pig: pixelArt(["pppppppp", "pppppppp", "pwkppkwp", "pppppppp", "ppssssps", "ppsnsnpp", "ppssssps", "pppppppp"], {
    p: "#efa6a6",
    w: "#ffffff",
    k: "#222222",
    s: "#e58c8c",
    n: "#9a4a4a",
  }),
  chicken: pixelArt(["wwwwww", "wkwwkw", "wwwwww", "wwyyww", "wwrrww", "wwrrww"], {
    w: "#f6f6f2",
    k: "#222222",
    y: "#f2b632",
    r: "#d8352a",
  }),
};

// Where an animal could stand at (x, z), or null if it can't go there (water, a wall, too steep).
export type Ground = (x: number, z: number) => number | null;

export interface MobInteract {
  kind: "mob";
  id: number;
}

export class Mob {
  readonly group = new THREE.Group();
  private readonly legs: THREE.Mesh[] = [];
  private readonly head: THREE.Mesh;
  private readonly bubble = new Label(0.3);
  private target: THREE.Vector3 | null = null;
  private wait = Math.random() * 4;
  private vy = 0;
  private bubbleUntil = 0;
  private readonly speed: number;

  constructor(
    readonly id: number,
    readonly kind: MobKind,
    at: THREE.Vector3,
  ) {
    const face = new THREE.MeshLambertMaterial({ map: FACES[kind] });
    if (kind === "sheep") {
      const wool = new THREE.MeshLambertMaterial({ map: texture("wool_white") });
      const skin = lambert("#cfc6ba");
      const body = box(0.75, 0.62, 1.05, wool);
      body.position.y = 0.78;
      this.head = box(0.4, 0.4, 0.42, [skin, skin, wool, skin, face, skin]);
      this.head.position.set(0, 0.95, 0.66);
      this.addLegs(0.22, 0.34, 0.5, 0.18, skin);
      this.group.add(body);
      this.speed = 0.9;
    } else if (kind === "pig") {
      const pink = lambert("#efa6a6");
      const body = box(0.68, 0.55, 0.95, pink);
      body.position.y = 0.6;
      this.head = box(0.46, 0.44, 0.4, [pink, pink, pink, pink, face, pink]);
      this.head.position.set(0, 0.7, 0.62);
      this.addLegs(0.2, 0.3, 0.33, 0.2, pink);
      this.group.add(body);
      this.speed = 0.8;
    } else {
      const white = lambert("#f6f6f2");
      const body = box(0.36, 0.34, 0.46, white);
      body.position.y = 0.42;
      this.head = box(0.24, 0.3, 0.2, [white, white, white, white, face, white]);
      this.head.position.set(0, 0.68, 0.26);
      const wingL = box(0.06, 0.22, 0.32, white);
      wingL.position.set(-0.21, 0.44, 0);
      const wingR = box(0.06, 0.22, 0.32, white);
      wingR.position.set(0.21, 0.44, 0);
      this.group.add(body, wingL, wingR);
      const yellow = lambert("#f2b632");
      for (const x of [-0.08, 0.08]) {
        const leg = box(0.05, 0.25, 0.05, yellow);
        leg.geometry.translate(0, -0.125, 0);
        leg.position.set(x, 0.25, 0);
        this.legs.push(leg);
        this.group.add(leg);
      }
      this.speed = 1.1;
    }
    this.group.add(this.head);
    this.bubble.sprite.position.y = kind === "chicken" ? 1.2 : 1.6;
    this.bubble.sprite.visible = false;
    this.group.add(this.bubble.sprite);
    this.group.position.copy(at);
    this.group.rotation.y = Math.random() * Math.PI * 2;
    this.group.traverse((o) => (o.userData.interact = { kind: "mob", id } satisfies MobInteract));
  }

  // Four legs hanging from the body, pivoting at the hip so they swing.
  private addLegs(size: number, length: number, front: number, side: number, material: THREE.Material) {
    for (const [x, z] of [
      [-side, front * 0.8],
      [side, front * 0.8],
      [-side, -front * 0.8],
      [side, -front * 0.8],
    ] as const) {
      const leg = box(size, length, size, material);
      leg.geometry.translate(0, -length / 2, 0);
      leg.position.set(x, length, z);
      this.legs.push(leg);
      this.group.add(leg);
    }
  }

  // Clicked: hop and say something.
  poke(t: number) {
    if (this.vy === 0) this.vy = 4.5;
    this.bubble.set([SOUNDS[this.kind]], { accent: "#ffffff", background: "rgba(0,0,0,0.6)" });
    this.bubble.sprite.visible = true;
    this.bubbleUntil = t + 2;
    this.target = null;
    this.wait = 1.5;
  }

  tick(dt: number, t: number, ground: Ground, player: THREE.Vector3) {
    dt = Math.min(dt, 0.1);
    const pos = this.group.position;
    let moving = false;
    if (t > this.bubbleUntil) this.bubble.sprite.visible = false;

    if (!this.target) {
      this.wait -= dt;
      if (this.wait <= 0) {
        const angle = Math.random() * Math.PI * 2;
        const distance = 2 + Math.random() * 6;
        this.target = new THREE.Vector3(pos.x + Math.cos(angle) * distance, 0, pos.z + Math.sin(angle) * distance);
      }
      // Look at the player when they come close.
      const to = new THREE.Vector3().subVectors(player, pos);
      if (to.length() < 4) this.turnToward(Math.atan2(to.x, to.z), dt);
    } else {
      const to = new THREE.Vector3(this.target.x - pos.x, 0, this.target.z - pos.z);
      const distance = to.length();
      if (distance < 0.15) this.rest();
      else {
        const dir = to.clone().normalize();
        const step = dir.clone().multiplyScalar(Math.min(distance, this.speed * dt));
        const here = ground(pos.x, pos.z) ?? pos.y;
        // Look a little ahead, so they stop at the edge rather than over it.
        const next = ground(pos.x + dir.x * 0.45, pos.z + dir.z * 0.45);
        // Stop at water, walls and anything more than one block up or two down.
        if (next === null || next - here > 1 || here - next > 2) this.rest();
        else {
          pos.x += step.x;
          pos.z += step.z;
          moving = true;
          this.turnToward(Math.atan2(to.x, to.z), dt);
        }
      }
    }

    // Climb up steps, fall down them, and land after a hop.
    const floor = ground(pos.x, pos.z) ?? pos.y;
    if (this.vy !== 0 || pos.y > floor + 0.01) {
      this.vy -= 22 * dt;
      pos.y += this.vy * dt;
      if (pos.y <= floor) {
        pos.y = floor;
        this.vy = 0;
      }
    } else if (pos.y < floor) pos.y = Math.min(floor, pos.y + 5 * dt);

    const swing = moving ? Math.sin(t * (this.kind === "chicken" ? 18 : 9)) * 0.6 : 0;
    this.legs.forEach((leg, i) => (leg.rotation.x = i % 2 === (i < 2 ? 0 : 1) ? swing : -swing));
    // Sheep graze, chickens peck.
    const grazing = !moving && this.kind !== "pig" && Math.sin(t * 0.7 + this.id) > 0.6;
    this.head.rotation.x = grazing ? (this.kind === "chicken" ? 0.9 : 0.6) : 0;
  }

  private rest() {
    this.target = null;
    this.wait = 2 + Math.random() * 5;
  }

  private turnToward(yaw: number, dt: number) {
    const diff = ((yaw - this.group.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    this.group.rotation.y += diff * Math.min(1, dt * 5);
  }

  dispose() {
    this.bubble.dispose();
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
  }
}
