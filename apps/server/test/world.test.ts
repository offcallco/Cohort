import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { issues, jobs, pipelineJobs, pipelines, users, workshopMessages, workshops } from "@cohort/db";
import type { WorldState } from "@cohort/shared";
import { createTestApp, signUp, type App } from "./helpers.ts";

let app: App;
let db: Awaited<ReturnType<typeof createTestApp>>["db"];
let cleanup: () => Promise<void>;
let cookie: string;
const call = async (method: "GET" | "POST", url: string, payload?: object) => {
  const res = await app.inject({ method, url, payload, headers: { cookie } });
  return { status: res.statusCode, body: res.json() };
};

beforeAll(async () => {
  ({ app, db, cleanup } = await createTestApp({ graceMs: 3600_000 }));
  ({ cookie } = await signUp(app));
  await call("POST", "/api/workspaces", { name: "Acme", slug: "acme" });
  await call("POST", "/api/workspaces/acme/projects", { name: "API", slug: "api", initReadme: true });
  await call("POST", "/api/workspaces/acme/projects", { name: "Web", slug: "web", initReadme: true });
});
afterAll(() => cleanup());

describe("world", () => {
  it("turns runs and waiting work into villagers, per building", async () => {
    const bot = db.select().from(users).all().find((u) => u.username === "claude-bot")!;
    const working = (await call("POST", "/api/projects/acme/api/issues", { title: "Rate limiting" })).body.issue;
    const job = db
      .insert(jobs)
      .values({ projectId: 1, issueId: working.id, kind: "implement", botId: bot.id, agentType: "claude-code", branch: "b", baseBranch: "main", status: "running", startedAt: new Date() })
      .returning()
      .get();
    app.jobs.logs.append(job.id, "→ Edit /x/worktrees/job-1/src/limit.ts\n");

    const blocked = (await call("POST", "/api/projects/acme/api/issues", { title: "Flaky test" })).body.issue;
    db.update(issues).set({ status: "blocked", assigneeId: bot.id }).where(eq(issues.id, blocked.id)).run();
    db.insert(jobs).values({ projectId: 1, issueId: blocked.id, kind: "implement", botId: bot.id, agentType: "claude-code", branch: "c", baseBranch: "main", status: "failed", error: "Tests timed out", finishedAt: new Date() }).run();

    // A workshop question stays with Jeb; a failing main is the building's alarm.
    const w = db.insert(workshops).values({ projectId: 1, title: "Payouts", botId: bot.id, baseBranch: "main", createdById: 3 }).returning().get();
    db.insert(workshopMessages).values({ workshopId: w.id, role: "agent", body: "Which schedules?" }).run();
    const p = db.insert(pipelines).values({ projectId: 1, ref: "main", sha: "x", status: "failed", source: "push", triggeredById: 3, finishedAt: new Date() }).returning().get();
    db.insert(pipelineJobs).values({ pipelineId: p.id, name: "lint", stage: "test", stageIndex: 1, script: "[]", status: "failed" }).run();

    const world = (await call("GET", "/api/world")).body as WorldState;
    const api = world.buildings.find((b) => b.slug === "api")!;
    expect(api.villagers.map((v) => [v.mood, v.agent, v.task, v.says])).toEqual([
      ["working", "claude-bot", "Rate limiting", "Editing src/limit.ts"],
      ["hand_up", "claude-bot", "Flaky test", "Failed: Tests timed out."],
    ]);
    expect(api.villagers[1]!.need).toMatchObject({ kind: "failed_job", action: { label: "Retry" } });
    expect(api.alarm).toBe("Failed: lint on main.");

    const web = world.buildings.find((b) => b.slug === "web")!;
    expect(web.villagers).toEqual([expect.objectContaining({ mood: "idle", agent: "claude-bot" })]);
    expect(web.alarm).toBeNull();

    expect(world.workshops.map((x) => x.title)).toEqual(["Payouts"]);
    expect(world.needsYou).toBe(3);
  });
});
