import { describe, expect, it } from "vitest";
import { Player, type Keys } from "./player.ts";

// A pool two blocks deep (x from 0 to 3, floor at y = -3, water up to y = -1) with a bank
// whose top is at y = 0, a block above the water: the deepest, steepest shore the land makes.
const pool = (x: number) => x >= 0 && x < 3;
const solid = (x: number, y: number) => (pool(x) ? y < -3 : y < 0);
const water = (x: number, y: number) => pool(x) && y >= -3 && y < -1;

const keys = (over: Partial<Keys>): Keys => ({ forward: false, back: false, left: false, right: false, jump: false, sprint: false, ...over });
const run = (player: Player, held: Keys, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 60) player.update(1 / 60, held);
};

describe("Player in water", () => {
  it("sinks slowly to the bottom", () => {
    const player = new Player((x, y) => solid(x, y), (x, y) => water(x, y));
    player.teleport(1, 0, 0, -1.5);
    run(player, keys({}), 0.25);
    expect(player.velocity.y).toBeGreaterThanOrEqual(-2.5);
    run(player, keys({}), 3);
    expect(player.position.y).toBeCloseTo(-3, 1);
  });

  it("can swim up and climb out onto the bank", () => {
    const player = new Player((x, y) => solid(x, y), (x, y) => water(x, y));
    player.teleport(1, 0, -Math.PI / 2, -3); // facing +x, toward the bank
    run(player, keys({ forward: true, jump: true }), 4);
    run(player, keys({}), 1);
    expect(player.position.x).toBeGreaterThan(3);
    expect(player.position.y).toBeCloseTo(0, 1);
  });

  it("jumps normally on land", () => {
    const player = new Player((x, y) => solid(x, y), (x, y) => water(x, y));
    player.teleport(5, 0, 0, 0);
    let peak = 0;
    run(player, keys({}), 0.5);
    for (let i = 0; i < 60; i++) {
      player.update(1 / 60, keys({ jump: i === 0 }));
      peak = Math.max(peak, player.position.y);
    }
    // Clears one block, not two: what makes the mountains unclimbable.
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThan(2);
  });
});
