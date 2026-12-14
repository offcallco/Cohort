import * as THREE from "three";

const RADIUS = 0.3;
const HEIGHT = 1.8;
const EYE = 1.62;
const WALK = 4.3;
const SPRINT = 6.5;
const GRAVITY = 28;
const JUMP = 8.4;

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

  constructor(private readonly solid: (x: number, y: number, z: number) => boolean) {}

  teleport(x: number, z: number, yaw: number) {
    this.position.set(x + 0.5, 0.01, z + 0.5);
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
        for (const dy of [0.01, HEIGHT / 2, HEIGHT - 0.01]) if (this.solid(x + dx, y + dy, z + dz)) return true;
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
    if (wish.lengthSq() > 0) wish.normalize().multiplyScalar(keys.sprint ? SPRINT : WALK);
    this.velocity.x = wish.x;
    this.velocity.z = wish.z;
    if (keys.jump && this.grounded) {
      this.velocity.y = JUMP;
      this.grounded = false;
    }
    this.velocity.y -= GRAVITY * dt;

    // Move one axis at a time so you slide along walls.
    const p = this.position;
    const nx = p.x + this.velocity.x * dt;
    if (!this.blocked(nx, p.y, p.z)) p.x = nx;
    const nz = p.z + this.velocity.z * dt;
    if (!this.blocked(p.x, p.y, nz)) p.z = nz;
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
