import * as THREE from "three";
import type { VillagerMood } from "@cohort/shared";
import { Label } from "./labels.ts";
import { pixelArt } from "./textures.ts";

// Original blocky characters: a villager (an agent run) and Jeb the sheep.

const box = (w: number, h: number, d: number, material: THREE.Material | THREE.Material[]) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
const lambert = (color: string) => new THREE.MeshLambertMaterial({ color });

// Each agent gets its own work clothes.
const OUTFITS: Record<string, { robe: string; trim: string }> = {
  "claude-bot": { robe: "#c96f3b", trim: "#f2d3a8" },
  "codex-bot": { robe: "#2f7f7a", trim: "#bfe8e0" },
};
const outfit = (agent: string) => OUTFITS[agent] ?? { robe: "#5a5fb0", trim: "#d6d8f5" };

const FACE = pixelArt(
  ["ssssssss", "ssssssss", "swwsswws", "skwsskws", "ssssssss", "sssmmsss", "ssssssss", "ssssssss"],
  { s: "#e0b48c", w: "#ffffff", k: "#2a2a2a", m: "#9a5a46" },
);

export interface Interactable {
  kind: "villager" | "jeb";
  id: string;
}

// A villager: walks to its spot, then types at its desk, waits, raises a hand, or wanders.
export class VillagerModel {
  readonly group = new THREE.Group();
  readonly label = new Label(0.2);
  readonly bubble = new Label(0.4);
  private readonly head: THREE.Mesh;
  private readonly armL: THREE.Group;
  private readonly armR: THREE.Group;
  private readonly legL: THREE.Mesh;
  private readonly legR: THREE.Mesh;
  private readonly monitor: THREE.Group;
  mood: VillagerMood = "idle";
  target = new THREE.Vector3();
  // Direction to face when at the target (toward the desk), in radians.
  facing = 0;
  private wanderUntil = 0;

  constructor(
    readonly id: string,
    agent: string,
    start: THREE.Vector3,
  ) {
    const { robe, trim } = outfit(agent);
    const skin = lambert("#e0b48c");
    const robeMat = lambert(robe);
    const trimMat = lambert(trim);
    const faceMat = new THREE.MeshLambertMaterial({ map: FACE });

    this.head = box(0.5, 0.5, 0.5, [skin, skin, robeMat, skin, faceMat, skin]);
    this.head.position.y = 1.55;
    const hood = box(0.56, 0.18, 0.56, robeMat);
    hood.position.y = 0.24;
    this.head.add(hood);

    const body = box(0.5, 0.75, 0.32, robeMat);
    body.position.y = 0.98;
    const belt = box(0.52, 0.08, 0.34, trimMat);
    belt.position.y = -0.1;
    body.add(belt);

    const arm = () => {
      const pivot = new THREE.Group();
      const mesh = box(0.16, 0.62, 0.16, robeMat);
      mesh.position.y = -0.28;
      const hand = box(0.14, 0.12, 0.14, skin);
      hand.position.y = -0.62;
      pivot.add(mesh, hand);
      return pivot;
    };
    this.armL = arm();
    this.armL.position.set(-0.33, 1.3, 0);
    this.armR = arm();
    this.armR.position.set(0.33, 1.3, 0);

    this.legL = box(0.2, 0.6, 0.22, trimMat);
    this.legL.position.set(-0.12, 0.3, 0);
    this.legR = box(0.2, 0.6, 0.22, trimMat);
    this.legR.position.set(0.12, 0.3, 0);

    // A little screen that appears on the desk while it works.
    this.monitor = new THREE.Group();
    const screen = box(0.5, 0.32, 0.05, new THREE.MeshLambertMaterial({ color: "#1d2a3a", emissive: new THREE.Color("#3fa0ff"), emissiveIntensity: 0.5 }));
    screen.position.set(0, 1.28, 0.62);
    const stand = box(0.08, 0.2, 0.08, lambert("#333333"));
    stand.position.set(0, 1.08, 0.62);
    this.monitor.add(screen, stand);

    this.group.add(this.head, body, this.armL, this.armR, this.legL, this.legR, this.monitor);
    // High enough that a raised hand shows under the name tag.
    this.label.sprite.position.y = 2.7;
    this.bubble.sprite.position.y = 3.25;
    this.group.add(this.label.sprite, this.bubble.sprite);
    this.group.position.copy(start);
    this.target.copy(start);
    this.group.traverse((o) => (o.userData.interact = { kind: "villager", id } satisfies Interactable));
  }

  // Name tags fade out up close, where the hover hint says the same thing.
  setNearness(distance: number) {
    const opacity = Math.min(1, Math.max(0, (distance - 2.5) / 2));
    this.label.sprite.material.opacity = opacity;
    this.label.sprite.visible = opacity > 0;
  }

  update(mood: VillagerMood, name: string, says: string) {
    this.mood = mood;
    this.label.set([name, says.length > 36 ? `${says.slice(0, 34)}…` : says], { accent: mood === "hand_up" ? "#ffd23f" : "#9fe0ff" });
    if (mood === "hand_up") this.bubble.set(["!"], { accent: "#ffd23f", background: "rgba(0,0,0,0.7)" });
    else if (mood === "waiting") this.bubble.set(["…"], { accent: "#cccccc", background: "rgba(0,0,0,0.5)" });
    else this.bubble.set([""], { background: "rgba(0,0,0,0)" });
    this.bubble.sprite.visible = mood === "hand_up" || mood === "waiting";
    this.monitor.visible = mood === "working";
  }

  // Moves toward the target and animates by mood. `t` is seconds since start.
  tick(dt: number, t: number) {
    const pos = this.group.position;
    const to = new THREE.Vector3().subVectors(this.target, pos);
    to.y = 0;
    const distance = to.length();
    const walking = distance > 0.08;
    if (walking) {
      const step = Math.min(distance, dt * 2.2);
      pos.addScaledVector(to.normalize(), step);
      this.group.rotation.y = Math.atan2(to.x, to.z);
    } else {
      // Turn to face the desk (or the room).
      const diff = ((this.facing - this.group.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      this.group.rotation.y += diff * Math.min(1, dt * 6);
    }

    const swing = walking ? Math.sin(t * 9) * 0.6 : 0;
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    this.head.rotation.x = 0;
    if (walking) {
      this.armL.rotation.set(-swing, 0, 0);
      this.armR.rotation.set(swing, 0, 0);
    } else if (this.mood === "working") {
      // Typing: arms forward, hands bouncing.
      this.armL.rotation.set(-1.25 + Math.sin(t * 14) * 0.12, 0, 0);
      this.armR.rotation.set(-1.25 + Math.sin(t * 14 + 1.7) * 0.12, 0, 0);
      this.head.rotation.x = 0.15;
    } else if (this.mood === "hand_up") {
      // Hand up, waving.
      this.armR.rotation.set(Math.PI, 0, Math.sin(t * 6) * 0.35);
      this.armL.rotation.set(0, 0, 0);
    } else {
      this.armL.rotation.set(Math.sin(t * 1.5) * 0.05, 0, 0);
      this.armR.rotation.set(-Math.sin(t * 1.5) * 0.05, 0, 0);
    }
    this.bubble.sprite.position.y = 2.8 + (this.mood === "hand_up" ? Math.sin(t * 4) * 0.08 : 0);
  }

  // Idle villagers pick a new spot to stroll to now and then.
  wander(t: number, area: { min: THREE.Vector3; max: THREE.Vector3 }) {
    if (this.mood !== "idle" || t < this.wanderUntil) return;
    this.wanderUntil = t + 3 + Math.random() * 4;
    this.target.set(area.min.x + Math.random() * (area.max.x - area.min.x), this.target.y, area.min.z + Math.random() * (area.max.z - area.min.z));
  }

  dispose() {
    this.label.dispose();
    this.bubble.dispose();
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
  }
}

const SHEEP_FACE = pixelArt(
  ["gggggggg", "gggggggg", "gwkggwkg", "gwwggwwg", "gggggggg", "ggpppggg", "gggggggg", "gggggggg"],
  { g: "#d9cfc4", w: "#ffffff", k: "#222222", p: "#c98f8f" },
);

// Jeb: a sheep whose wool slowly cycles through the rainbow.
export class JebModel {
  readonly group = new THREE.Group();
  readonly label = new Label(0.32);
  private readonly wool: THREE.MeshLambertMaterial;
  private readonly head: THREE.Mesh;
  private readonly legs: THREE.Mesh[] = [];

  constructor(at: THREE.Vector3) {
    this.wool = new THREE.MeshLambertMaterial({ color: "#ffffff" });
    const skin = lambert("#d9cfc4");
    const faceMat = new THREE.MeshLambertMaterial({ map: SHEEP_FACE });
    const body = box(0.9, 0.75, 1.3, this.wool);
    body.position.y = 0.95;
    // The head sits low and forward of the body, like a grazing sheep.
    this.head = box(0.46, 0.46, 0.5, [skin, skin, this.wool, skin, faceMat, skin]);
    this.head.position.set(0, 1.12, 0.82);
    const fluff = box(0.52, 0.14, 0.36, this.wool);
    fluff.position.set(0, 0.28, -0.06);
    const earL = box(0.18, 0.08, 0.12, skin);
    earL.position.set(-0.3, 0.12, -0.08);
    const earR = box(0.18, 0.08, 0.12, skin);
    earR.position.set(0.3, 0.12, -0.08);
    this.head.add(fluff, earL, earR);
    for (const [x, z] of [
      [-0.28, 0.42],
      [0.28, 0.42],
      [-0.28, -0.42],
      [0.28, -0.42],
    ] as const) {
      const leg = box(0.22, 0.6, 0.22, skin);
      leg.position.set(x, 0.3, z);
      this.legs.push(leg);
      this.group.add(leg);
    }
    this.group.add(body, this.head);
    this.label.set(["Jeb", "Let's plan your next build"], { accent: "#ffd23f" });
    this.label.sprite.position.y = 2.2;
    this.group.add(this.label.sprite);
    this.group.position.copy(at);
    this.group.traverse((o) => (o.userData.interact = { kind: "jeb", id: "jeb" } satisfies Interactable));
  }

  // Rainbow wool, a gentle bob, and a glance toward the player when they're near.
  tick(t: number, player: THREE.Vector3, talking: boolean) {
    this.wool.color.setHSL((t * 0.08) % 1, 0.75, 0.62);
    this.head.position.y = 1.12 + Math.sin(t * 2) * 0.03;
    const to = new THREE.Vector3().subVectors(player, this.group.position);
    if (to.length() < 8) this.group.rotation.y += (((Math.atan2(to.x, to.z) - this.group.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * 0.08;
    this.label.set(["Jeb", talking ? "Thinking…" : "Let's plan your next build"], { accent: "#ffd23f" });
  }
}
