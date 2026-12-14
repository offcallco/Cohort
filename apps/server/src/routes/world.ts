import type { FastifyInstance } from "fastify";
import { eq } from "drizzle-orm";
import { users, type Db } from "@cohort/db";
import type { Villager, WorldBuilding, WorldState } from "@cohort/shared";
import { requireUser } from "../http.ts";
import type { MissionService } from "../mission.ts";
import type { Workshops } from "../workshops/service.ts";
import { repoSummaries } from "./reposList.ts";

// The world view in one request: a building per repo with its villagers (one per agent run or
// thing waiting on you), and Jeb's open workshops.
export async function worldRoutes(
  app: FastifyInstance,
  { db, reposRoot, mission, workshops }: { db: Db; reposRoot: string; mission: MissionService; workshops: Workshops },
) {
  app.addHook("preHandler", requireUser);

  app.get("/api/world", async (): Promise<WorldState> => {
    const [repos, needs] = await Promise.all([repoSummaries(db, reposRoot), mission.needsYou()]);
    const runs = mission.running();
    const firstBot = db.select({ username: users.username }).from(users).where(eq(users.kind, "bot")).get()?.username ?? "agent";

    const buildings: WorldBuilding[] = repos.map((r) => {
      const path = `${r.workspace}/${r.slug}`;
      const villagers: Villager[] = [
        ...runs
          .filter((run) => run.project === path)
          .map(
            (run): Villager => ({
              id: `job-${run.jobId}`,
              agent: run.agent,
              mood: run.status === "running" ? "working" : "waiting",
              says: run.phase,
              task: run.task,
              href: run.taskHref,
              jobId: run.jobId,
              need: null,
            }),
          ),
        // Workshop questions belong to Jeb, and a failing main is the building's alarm.
        ...needs
          .filter((n) => n.project === path && n.kind !== "workshop" && n.kind !== "failed_pipeline")
          .map(
            (n): Villager => ({
              id: n.id,
              agent: n.agent ?? firstBot,
              mood: "hand_up",
              says: n.need,
              task: n.title,
              href: n.href,
              jobId: null,
              need: n,
            }),
          ),
      ];
      if (villagers.length === 0) {
        villagers.push({ id: `idle-${path}`, agent: firstBot, mood: "idle", says: "Nothing to do here. Give me an issue, or plan one with Jeb.", task: null, href: null, jobId: null, need: null });
      }
      const alarm = needs.find((n) => n.project === path && n.kind === "failed_pipeline");
      return { workspace: r.workspace, slug: r.slug, name: r.name, description: r.description, health: r, villagers, alarm: alarm?.need ?? null };
    });

    return { buildings, workshops: workshops.listActive(), needsYou: needs.length };
  });
}
