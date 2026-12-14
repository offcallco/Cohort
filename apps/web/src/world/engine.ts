import * as THREE from "three";
import type { Villager, WorldBuilding, WorldState } from "@cohort/shared";
import { buildVillage } from "./build.ts";
import { JebModel, VillagerModel, type Interactable } from "./characters.ts";
import { Label } from "./labels.ts";
import { assignSlots, planVillage, type BuildingPlan, type Point, type VillagePlan } from "./layout.ts";
import { Player, type Keys } from "./player.ts";

export type Target =
  | { kind: "villager"; building: WorldBuilding; villager: Villager }
  | { kind: "jeb" }
  | { kind: "sign"; building: WorldBuilding };

export interface EngineEvents {
  onHover(target: Target | null): void;
  onInteract(target: Target): void;
  onLockChange(locked: boolean): void;
  // Something happened worth a line in the chat log.
  onEvent(text: string): void;
}

const REACH = 6;
const SKY = new THREE.Color("#8ec5ff");

const center = (p: Point) => new THREE.Vector3(p.x + 0.5, 0, p.z + 0.5);
const faceToward = (from: Point, to: Point) => Math.atan2(to.x - from.x, to.z - from.z);

// Owns the three.js scene: the village, its villagers, Jeb, the player and the game loop.
export class WorldEngine {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(70, 1, 0.05, 400);
  private readonly player: Player;
  private readonly keys: Keys = { forward: false, back: false, left: false, right: false, jump: false, sprint: false };
  private readonly raycaster = new THREE.Raycaster();
  private village: { key: string; plan: VillagePlan; mesh: THREE.Group; solid: (x: number, y: number, z: number) => boolean } | null = null;
  private readonly villagers = new Map<string, { model: VillagerModel; data: Villager; building: string }>();
  private readonly deskSlots = new Map<string, Map<string, number>>();
  private readonly helpSlots = new Map<string, Map<string, number>>();
  private readonly banners = new Map<string, Label>();
  private readonly signs = new THREE.Group();
  private jeb: JebModel | null = null;
  private buildings = new Map<string, WorldBuilding>();
  private hovered: Target | null = null;
  private frozen = false;
  private jebThinking = false;
  private running = true;
  private last = performance.now();
  private start = performance.now();
  private dragging: { x: number; y: number; moved: boolean } | null = null;
  sensitivity = 0.0025;
  // Drag with the mouse to look, for people who'd rather not capture the pointer.
  dragLook = false;

  constructor(
    private readonly container: HTMLElement,
    private readonly events: EngineEvents,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    this.scene.background = SKY;
    this.scene.fog = new THREE.Fog(SKY, 45, 130);
    this.scene.add(new THREE.HemisphereLight("#ffffff", "#6b8a4a", 1.6));
    const sun = new THREE.DirectionalLight("#fff4dc", 1.4);
    sun.position.set(30, 60, 20);
    this.scene.add(sun, this.signs);
    this.player = new Player((x, y, z) => this.village?.solid(x, y, z) ?? y < 0);
    this.resize();
    this.bindInput();
    requestAnimationFrame(this.loop);
  }

  // --- Data -------------------------------------------------------------------------------

  setWorld(state: WorldState) {
    const keyOf = (b: WorldBuilding) => `${b.workspace}/${b.slug}`;
    const next = new Map(state.buildings.map((b) => [keyOf(b), b]));
    const alarms = new Set(state.buildings.filter((b) => b.alarm).map(keyOf));
    const layoutKey = `${[...next.keys()].sort().join(",")}|${[...alarms].sort().join(",")}`;
    const firstLoad = !this.village;
    if (!this.village || this.village.key !== layoutKey) this.rebuild(layoutKey, [...next.keys()], alarms);
    if (firstLoad) this.goToSpawn();
    this.logChanges(next);
    this.buildings = next;
    this.syncVillagers();
    this.syncBanners();
  }

  setJebThinking(thinking: boolean) {
    this.jebThinking = thinking;
  }

  private rebuild(key: string, repoKeys: string[], alarms: Set<string>) {
    if (this.village) {
      this.scene.remove(this.village.mesh);
      this.village.mesh.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
    }
    const plan = planVillage(repoKeys);
    const voxels = buildVillage(plan, alarms);
    const mesh = voxels.build();
    this.scene.add(mesh);
    this.village = { key, plan, mesh, solid: (x, y, z) => voxels.solid(x, y, z) };

    // Signs by each door.
    this.signs.clear();
    for (const b of plan.buildings) this.signs.add(this.makeSign(b));
    // Jeb in the middle of the hall.
    const hall = plan.buildings.find((b) => b.kind === "jeb")!;
    if (!this.jeb) {
      this.jeb = new JebModel(center(hall.center));
      this.scene.add(this.jeb.group);
    } else this.jeb.group.position.copy(center(hall.center));
  }

  private makeSign(b: BuildingPlan) {
    const group = new THREE.Group();
    const wood = new THREE.MeshLambertMaterial({ color: "#a07a48" });
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.1, 0.12), wood);
    post.position.y = 0.55;
    const board = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.75, 0.08), wood);
    board.position.y = 1.35;
    const label = new Label(0.2);
    const [workspace, slug] = b.key.split("/");
    label.set(b.kind === "jeb" ? ["Jeb's", "Planning Hall"] : [slug ?? b.key, workspace ?? ""], { background: "rgba(80,55,25,0.95)", accent: "#fff3d6" });
    label.sprite.position.set(0, 1.35, 0.1);
    group.add(post, board, label.sprite);
    group.position.copy(center(b.sign));
    group.rotation.y = faceToward(b.door, b.doorstep);
    group.traverse((o) => (o.userData.sign = b.key));
    return group;
  }

  private syncBanners() {
    if (!this.village) return;
    for (const b of this.village.plan.buildings) {
      if (b.kind === "jeb") continue;
      const data = this.buildings.get(b.key);
      if (!data) continue;
      let label = this.banners.get(b.key);
      if (!label) {
        label = new Label(0.5);
        this.banners.set(b.key, label);
        this.scene.add(label.sprite);
      }
      const working = data.villagers.filter((v) => v.mood === "working").length;
      const hands = data.villagers.filter((v) => v.mood === "hand_up").length;
      const status = [working && `${working} working`, hands && `${hands} need${hands === 1 ? "s" : ""} you`, data.alarm && "main is failing"].filter(Boolean).join(" · ") || "quiet";
      label.set([b.key, status], { accent: hands || data.alarm ? "#ffd23f" : "#ffffff" });
      label.sprite.position.set(b.rect.x + b.rect.w / 2, 7.2, b.rect.z + b.rect.d / 2);
    }
  }

  private syncVillagers() {
    if (!this.village) return;
    const seen = new Set<string>();
    for (const plan of this.village.plan.buildings) {
      const data = this.buildings.get(plan.key);
      if (!data) continue;
      const atDesk = data.villagers.filter((v) => v.mood === "working" || v.mood === "waiting");
      const desks = assignSlots(atDesk, this.deskSlots.get(plan.key) ?? new Map(), plan.desks.length);
      this.deskSlots.set(plan.key, desks);
      const helping = data.villagers.filter((v) => v.mood === "hand_up");
      const helps = assignSlots(helping, this.helpSlots.get(plan.key) ?? new Map(), plan.helpSpots.length);
      this.helpSlots.set(plan.key, helps);

      for (const v of data.villagers) {
        let spot: Point | null = null;
        let facing = 0;
        if (desks.has(v.id)) {
          const { desk, seat } = plan.desks[desks.get(v.id)!]!;
          spot = seat;
          facing = faceToward(seat, desk);
        } else if (helps.has(v.id)) {
          spot = plan.helpSpots[helps.get(v.id)!]!;
          facing = faceToward(plan.helpSpots[helps.get(v.id)!]!, plan.doorstep);
        } else if (v.mood === "idle") {
          spot = plan.center;
        }
        if (!spot) continue; // More villagers than desks: the banner still counts them.
        seen.add(v.id);
        let entry = this.villagers.get(v.id);
        if (!entry) {
          // New villagers walk in through the door.
          const model = new VillagerModel(v.id, v.agent, center(plan.door));
          this.scene.add(model.group);
          entry = { model, data: v, building: plan.key };
          this.villagers.set(v.id, entry);
        }
        entry.data = v;
        entry.building = plan.key;
        entry.model.update(v.mood, `${v.agent}`, v.says);
        if (v.mood !== "idle") entry.model.target.copy(center(spot));
        entry.model.facing = facing;
      }
    }
    for (const [id, entry] of this.villagers) {
      if (seen.has(id)) continue;
      this.scene.remove(entry.model.group);
      entry.model.dispose();
      this.villagers.delete(id);
    }
  }

  private logChanges(next: Map<string, WorldBuilding>) {
    if (this.buildings.size === 0) return;
    const before = new Map<string, Villager>();
    for (const b of this.buildings.values()) for (const v of b.villagers) before.set(v.id, v);
    for (const [key, b] of next) {
      for (const v of b.villagers) {
        const old = before.get(v.id);
        if (v.mood === "hand_up" && old?.mood !== "hand_up") this.events.onEvent(`${v.agent} in ${key} raised a hand: ${v.says}`);
        if (v.mood === "working" && !old) this.events.onEvent(`${v.agent} sat down at a desk in ${key}: ${v.task ?? ""}`);
      }
    }
    const now = new Set([...next.values()].flatMap((b) => b.villagers.map((v) => v.id)));
    for (const [id, v] of before) if (v.mood === "working" && !now.has(id)) this.events.onEvent(`${v.agent} got up from the desk: ${v.task ?? "work"} is done for now`);
  }

  // --- Movement ---------------------------------------------------------------------------

  private goToSpawn() {
    const s = this.village!.plan.spawn;
    this.player.teleport(s.x, s.z, s.yaw);
  }

  // In the doorway, facing the room.
  teleportTo(key: string) {
    const b = this.village?.plan.buildings.find((x) => x.key === key);
    if (!b) return;
    const inward = { x: b.door.x - b.doorstep.x, z: b.door.z - b.doorstep.z };
    const stand = b.door;
    // Camera yaw 0 looks toward -z, so facing a direction (dx, dz) is atan2(-dx, -dz).
    this.player.teleport(stand.x, stand.z, Math.atan2(-inward.x, -inward.z));
  }

  // Map data for the HUD: buildings with their footprints and the player's position.
  mapView() {
    return {
      buildings: this.village?.plan.buildings ?? [],
      bounds: this.village?.plan.bounds ?? { x: -20, z: -20, w: 40, d: 40 },
      player: { x: this.player.position.x, z: this.player.position.z, yaw: this.player.yaw },
    };
  }

  // Panels pause movement; the pointer is released while they're open.
  setFrozen(frozen: boolean) {
    this.frozen = frozen;
    for (const k of Object.keys(this.keys) as (keyof Keys)[]) this.keys[k] = false;
    if (frozen && document.pointerLockElement) document.exitPointerLock();
  }

  setKey(key: keyof Keys, down: boolean) {
    this.keys[key] = down;
  }

  lock() {
    if (!this.frozen) void this.renderer.domElement.requestPointerLock?.();
  }

  // --- Input ------------------------------------------------------------------------------

  private readonly onKey = (e: KeyboardEvent) => {
    if (this.frozen || (e.target as HTMLElement).closest("input, textarea, select")) return;
    const down = e.type === "keydown";
    const map: Record<string, keyof Keys> = {
      KeyW: "forward",
      ArrowUp: "forward",
      KeyS: "back",
      ArrowDown: "back",
      KeyA: "left",
      ArrowLeft: "left",
      KeyD: "right",
      ArrowRight: "right",
      Space: "jump",
      ShiftLeft: "sprint",
      ShiftRight: "sprint",
    };
    const k = map[e.code];
    if (k) {
      this.keys[k] = down;
      e.preventDefault();
    }
    if (down && e.code === "KeyE" && this.hovered) this.events.onInteract(this.hovered);
  };

  private readonly onMouseMove = (e: MouseEvent) => {
    if (document.pointerLockElement === this.renderer.domElement) this.player.look(e.movementX, e.movementY, this.sensitivity);
  };

  private readonly onLock = () => this.events.onLockChange(document.pointerLockElement === this.renderer.domElement);

  private readonly onResize = () => this.resize();

  private bindInput() {
    const canvas = this.renderer.domElement;
    window.addEventListener("keydown", this.onKey);
    window.addEventListener("keyup", this.onKey);
    document.addEventListener("mousemove", this.onMouseMove);
    document.addEventListener("pointerlockchange", this.onLock);
    window.addEventListener("resize", this.onResize);
    canvas.addEventListener("mousedown", () => {
      if (this.frozen) return;
      if (document.pointerLockElement !== canvas) {
        // Touch devices, and drag-to-look, don't capture the pointer.
        if (!matchMedia("(pointer: coarse)").matches && !this.dragLook) this.lock();
        return;
      }
      // Right click (or left) talks to what you're looking at.
      if (this.hovered) this.events.onInteract(this.hovered);
    });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    // Touch: drag to look, tap to talk.
    canvas.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && (!this.dragLook || document.pointerLockElement === canvas)) return;
      this.dragging = { x: e.clientX, y: e.clientY, moved: false };
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.dragging.x;
      const dy = e.clientY - this.dragging.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) this.dragging.moved = true;
      this.player.look(dx * 1.6, dy * 1.6, this.sensitivity);
      this.dragging.x = e.clientX;
      this.dragging.y = e.clientY;
    });
    canvas.addEventListener("pointerup", (e) => {
      if (!this.dragging) return;
      if (!this.dragging.moved && !this.frozen) {
        const rect = canvas.getBoundingClientRect();
        const target = this.pick(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1));
        if (target) this.events.onInteract(target);
      }
      this.dragging = null;
    });
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.container;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / Math.max(1, h);
    // On tall screens, keep about 80° across so the room still fits; widescreen keeps 70° up and down.
    const across = (80 * Math.PI) / 180;
    const fitWidth = (2 * Math.atan(Math.tan(across / 2) / this.camera.aspect) * 180) / Math.PI;
    this.camera.fov = Math.min(110, Math.max(70, fitWidth));
    this.camera.updateProjectionMatrix();
  }

  // What's under a point on screen (the crosshair by default), within reach.
  private pick(at = new THREE.Vector2(0, 0)): Target | null {
    this.raycaster.setFromCamera(at, this.camera);
    this.raycaster.far = REACH;
    const candidates: THREE.Object3D[] = [...[...this.villagers.values()].map((v) => v.model.group), ...(this.jeb ? [this.jeb.group] : []), this.signs];
    for (const hit of this.raycaster.intersectObjects(candidates, true)) {
      const sign = hit.object.userData.sign as string | undefined;
      if (sign) {
        if (sign === "jeb") return { kind: "jeb" };
        const building = this.buildings.get(sign);
        if (building) return { kind: "sign", building };
      }
      const interact = hit.object.userData.interact as Interactable | undefined;
      if (interact?.kind === "jeb") return { kind: "jeb" };
      if (interact?.kind === "villager") {
        const entry = this.villagers.get(interact.id);
        const building = entry ? this.buildings.get(entry.building) : undefined;
        if (entry && building) return { kind: "villager", building, villager: entry.data };
      }
    }
    return null;
  }

  // --- Loop -------------------------------------------------------------------------------

  private readonly loop = (now: number) => {
    if (!this.running) return;
    const dt = (now - this.last) / 1000;
    this.last = now;
    const t = (now - this.start) / 1000;
    if (!this.frozen) this.player.update(dt, this.keys);
    this.player.applyTo(this.camera);
    for (const { model, building } of this.villagers.values()) {
      const plan = this.village?.plan.buildings.find((b) => b.key === building);
      if (plan && model.mood === "idle") {
        model.wander(t, {
          min: new THREE.Vector3(plan.rect.x + 2.5, 0, plan.rect.z + 2.5),
          max: new THREE.Vector3(plan.rect.x + plan.rect.w - 2.5, 0, plan.rect.z + plan.rect.d - 2.5),
        });
      }
      model.tick(dt, t);
      model.setNearness(model.group.position.distanceTo(this.player.position));
    }
    this.jeb?.tick(t, this.player.position, this.jebThinking);
    const hovered = this.frozen ? null : this.pick();
    const same = hovered && this.hovered && hovered.kind === this.hovered.kind && JSON.stringify(hovered) === JSON.stringify(this.hovered);
    if (!same && (hovered || this.hovered)) {
      this.hovered = hovered;
      this.events.onHover(hovered);
    }
    this.renderer.render(this.scene, this.camera);
    requestAnimationFrame(this.loop);
  };

  dispose() {
    this.running = false;
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("keyup", this.onKey);
    document.removeEventListener("mousemove", this.onMouseMove);
    document.removeEventListener("pointerlockchange", this.onLock);
    window.removeEventListener("resize", this.onResize);
    if (document.pointerLockElement) document.exitPointerLock();
    for (const { model } of this.villagers.values()) model.dispose();
    for (const label of this.banners.values()) label.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
