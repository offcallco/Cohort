import { describe, expect, it } from "vitest";
import { assignSlots, DESKS, LOT, planVillage, slots } from "./layout.ts";

describe("planVillage", () => {
  it("puts Jeb's hall in the middle and a house per repo around it", () => {
    const village = planVillage(["acme/web", "acme/api", "internal/tools"]);
    expect(village.buildings.map((b) => b.key)).toEqual(["jeb", "acme/api", "acme/web", "internal/tools", LOT]);
    expect(village.buildings.at(-1)!.kind).toBe("lot");
    expect(village.buildings[0]!.rect).toMatchObject({ x: -6, z: -6, w: 13, d: 13 });
    for (const b of village.buildings) expect(b.desks).toHaveLength(DESKS);
  });

  it("never overlaps houses", () => {
    const village = planVillage(Array.from({ length: 20 }, (_, i) => `ws/repo-${i}`));
    const rects = village.buildings.map((b) => b.rect);
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i]!;
        const b = rects[j]!;
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.z < b.z + b.d && b.z < a.z + a.d;
        expect(overlap).toBe(false);
      }
  });

  it("keeps desks, help spots and doors inside or at the walls of their house", () => {
    for (const b of planVillage(["a/1", "a/2", "a/3", "a/4", "a/5"]).buildings) {
      const inside = (p: { x: number; z: number }) => p.x > b.rect.x && p.x < b.rect.x + b.rect.w - 1 && p.z > b.rect.z && p.z < b.rect.z + b.rect.d - 1;
      for (const { desk, seat } of b.desks) {
        expect(inside(desk)).toBe(true);
        expect(inside(seat)).toBe(true);
      }
      for (const spot of b.helpSpots) expect(inside(spot)).toBe(true);
      const onWall = b.door.x === b.rect.x || b.door.x === b.rect.x + b.rect.w - 1 || b.door.z === b.rect.z || b.door.z === b.rect.z + b.rect.d - 1;
      expect(onWall).toBe(true);
    }
  });

  it("faces doors toward the hall and connects them with paths", () => {
    const village = planVillage(["n/1", "n/2", "n/3", "n/4"]);
    const paths = new Set(village.paths.map((p) => `${p.x},${p.z}`));
    for (const b of village.buildings.slice(1)) {
      const before = Math.abs(b.door.x) + Math.abs(b.door.z);
      const after = Math.abs(b.doorstep.x) + Math.abs(b.doorstep.z);
      expect(after).toBeLessThan(before);
      expect(paths.has(`${b.doorstep.x},${b.doorstep.z}`)).toBe(true);
    }
  });

  it("is the same every time", () => {
    expect(planVillage(["x/1", "y/2"])).toEqual(planVillage(["y/2", "x/1"]));
  });
});

describe("slots", () => {
  it("fills the nearest ring first", () => {
    expect(slots(8).every((s) => Math.max(Math.abs(s.x), Math.abs(s.z)) === 1)).toBe(true);
    expect(Math.max(...slots(9).map((s) => Math.max(Math.abs(s.x), Math.abs(s.z))))).toBe(2);
  });
});

describe("assignSlots", () => {
  it("keeps villagers at their desks and fills free ones", () => {
    const first = assignSlots([{ id: "a" }, { id: "b" }], new Map(), 3);
    expect([...first]).toEqual([
      ["a", 0],
      ["b", 1],
    ]);
    const second = assignSlots([{ id: "c" }, { id: "b" }], first, 3);
    expect(second.get("b")).toBe(1);
    expect(second.get("c")).toBe(0);
    expect(assignSlots([{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }], new Map(), 3).size).toBe(3);
  });
});
