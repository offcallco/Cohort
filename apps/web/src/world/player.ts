import * as THREE from "three";

const RADIUS = 0.3;
const HEIGHT = 1.8;
const EYE = 1.62;
const WALK = 4.3;
const SPRINT = 6.5;
const GRAVITY = 28;
const JUMP = 8.4;
// In water: slower, floatier, and holding jump swims up.
const SWIM = 0.55;
const SWIM_UP = 3.2;
const SINK = 2.5;

export interface Keys {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
  jump: boolean;
  sprint: boolean;
}

// First-person walking with gravity and block collision. `position` is the feet.
export class Player {
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  private grounded = false;
  // Bumped into something sideways last step: in water, jumping then climbs out onto the bank.
  private againstWall = false;

  constructor(
    private readonly solid: (x: number, y: number, z: number) => boolean,
    private readonly water: (x: number, y: number, z: number) => boolean = () => false,
  ) {}

  // Whether the player's waist is in water.
  get swimming() {
    return this.water(this.position.x, this.position.y + 0.5, this.position.z);
  }

  // Whether the camera is under water.
  get underwater() {
    return this.water(this.position.x, this.position.y + EYE, this.position.z);
  }

  teleport(x: number, z: number, yaw: number, ground = 0) {
    this.position.set(x + 0.5, ground + 0.01, z + 0.5);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0;
  }

  look(dx: number, dy: number, sensitivity: number) {
    this.yaw -= dx * sensitivity;
    this.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, this.pitch - dy * sensitivity));
  }

  applyTo(camera: THREE.PerspectiveCamera) {
    camera.position.set(this.position.x, this.position.y + EYE, this.position.z);
    camera.rotation.set(this.pitch, this.yaw, 0, "YXZ");
  }

  private blocked(x: number, y: number, z: number) {
    for (const dx of [-RADIUS, RADIUS])
      for (const dz of [-RADIUS, RADIUS])
        for (const dy of [0, HEIGHT / 2, HEIGHT - 0.01]) if (this.solid(x + dx, y + dy, z + dz)) return true;
    return false;
  }

  update(dt: number, keys: Keys) {
    dt = Math.min(dt, 0.05);
    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const wish = new THREE.Vector3();
    if (keys.forward) wish.add(forward);
    if (keys.back) wish.sub(forward);
    if (keys.right) wish.add(right);
    if (keys.left) wish.sub(right);
    const swimming = this.swimming;
    if (wish.lengthSq() > 0) wish.normalize().multiplyScalar((keys.sprint ? SPRINT : WALK) * (swimming ? SWIM : 1));
    this.velocity.x = wish.x;
    this.velocity.z = wish.z;
    if (keys.jump && this.grounded) {
      this.velocity.y = JUMP;
      this.grounded = false;
    } else if (keys.jump && this.againstWall && this.water(this.position.x, this.position.y + 0.1, this.position.z)) {
      // Swimming into a bank with your feet still wet: a full jump up onto it.
      this.velocity.y = JUMP;
    } else if (keys.jump && swimming) this.velocity.y = SWIM_UP;
    // Water slows sinking; rising feels the same as on land.
    if (swimming && this.velocity.y < 0) this.velocity.y = Math.max(-SINK, this.velocity.y - GRAVITY * 0.25 * dt);
    else this.velocity.y -= GRAVITY * dt;

    // Move one axis at a time so you slide along walls.
    const p = this.position;
    const nx = p.x + this.velocity.x * dt;
    const blockedX = this.blocked(nx, p.y, p.z);
    if (!blockedX) p.x = nx;
    const nz = p.z + this.velocity.z * dt;
    const blockedZ = this.blocked(p.x, p.y, nz);
    if (!blockedZ) p.z = nz;
    this.againstWall = (blockedX && this.velocity.x !== 0) || (blockedZ && this.velocity.z !== 0);
    const ny = p.y + this.velocity.y * dt;
    if (this.blocked(p.x, ny, p.z)) {
      if (this.velocity.y < 0) {
        this.grounded = true;
        p.y = Math.ceil(ny - 0.01);
      }
      this.velocity.y = 0;
    } else {
      p.y = ny;
      this.grounded = false;
    }
    // Never fall out of the world.
    if (p.y < -10) p.y = 1;
  }
}
