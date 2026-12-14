import Fastify from "fastify";
import type { AuthMode } from "./config.ts";
import cookie from "@fastify/cookie";
import fastifyStatic from "@fastify/static";
import { existsSync } from "node:fs";
import type { Db } from "@cohort/db";
import type { User } from "@cohort/shared";
import { SESSION_COOKIE, ensureLocalUser, userForAccessToken, userForSession } from "./auth.ts";
import { authRoutes } from "./routes/auth.ts";
import { tokenRoutes } from "./routes/tokens.ts";
import { workspaceRoutes } from "./routes/workspaces.ts";
import { repoRoutes } from "./routes/repos.ts";
import { issueRoutes } from "./routes/issues.ts";
import { gitHttpRoutes } from "./git/http.ts";
import websocket from "@fastify/websocket";
import { ensureBots } from "./bots.ts";
import { JobLogs } from "./jobs/logs.ts";
import { Jobs } from "./jobs/service.ts";
import { RunnerHub, type HubOptions } from "./runners/hub.ts";
import { runnerRoutes } from "./routes/runners.ts";
import { jobRoutes } from "./routes/jobs.ts";
import { mergeRequestRoutes } from "./routes/mrs.ts";
import { workshopRoutes } from "./routes/workshops.ts";
import { Workshops } from "./workshops/service.ts";
import { Pipelines } from "./pipelines/service.ts";
import { pipelineRoutes } from "./routes/pipelines.ts";
import { missionRoutes } from "./routes/mission.ts";
import { MissionService } from "./mission.ts";
import { StoryService } from "./issues/story.ts";
import { reposListRoutes } from "./routes/reposList.ts";
import { activityRoutes } from "./routes/activity.ts";
import { worldRoutes } from "./routes/world.ts";
import { join } from "node:path";

declare module "fastify" {
  interface FastifyRequest {
    user: User | null;
  }
  interface FastifyInstance {
    hub: RunnerHub;
    jobs: Jobs;
    pipelines: Pipelines;
  }
}

export interface AppOptions {
  db: Db;
  // Folder holding the bare repos.
  reposRoot: string;
  // Folder for job logs.
  logsDir: string;
  hub?: HubOptions;
  // Built web app to serve at "/". Omitted in dev, where Vite serves the UI.
  webDist?: string;
  allowedHosts?: string[];
  logger?: boolean;
  // "none" treats every request as the one local person. Only for a server bound to loopback.
  auth?: AuthMode;
}

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

// True when the browser says the request comes from another website.
function crossSite(headers: Record<string, string | string[] | undefined>, hosts: Set<string>): boolean {
  if (headers["sec-fetch-site"] === "cross-site") return true;
  const origin = headers.origin;
  if (typeof origin !== "string") return false;
  try {
    return !hosts.has(new URL(origin).hostname);
  } catch {
    return true;
  }
}

export async function buildApp({ db, reposRoot, logsDir, hub: hubOptions, webDist, allowedHosts = [], logger = false, auth = "password" }: AppOptions) {
  const app = Fastify({ logger });
  const hosts = new Set([...LOCAL_HOSTS, ...allowedHosts]);

  // Reject requests addressed to unknown hostnames. Stops other websites from reaching
  // this local server through DNS rebinding.
  app.addHook("onRequest", async (request, reply) => {
    if (!hosts.has(request.hostname)) {
      return reply.code(403).send({ error: `Host "${request.hostname}" is not allowed` });
    }
    // Other websites can send requests here from your browser. Refuse anything from another
    // site that could change something or read a live stream. Git and scripts send no Origin.
    const changes = !["GET", "HEAD", "OPTIONS"].includes(request.method) || request.headers.upgrade !== undefined;
    if (changes && crossSite(request.headers, hosts)) {
      return reply.code(403).send({ error: "Requests from other websites are not allowed" });
    }
  });

  await app.register(cookie);
  await app.register(websocket);

  ensureBots(db);
  const jobs = new Jobs(db, reposRoot, new JobLogs(logsDir));
  const pipelines = new Pipelines(db, reposRoot, new JobLogs(join(logsDir, "ci")));
  jobs.pipelines = pipelines;
  const hub = new RunnerHub(db, jobs, pipelines, hubOptions);
  const workshops = new Workshops(db, reposRoot, jobs);
  workshops.broadcaster = hub;
  hub.start();
  app.addHook("onClose", async () => hub.stop());
  app.decorate("hub", hub);
  app.decorate("jobs", jobs);
  app.decorate("pipelines", pipelines);

  // With sign-in off, whoever can reach the server is the local person.
  const localUser = auth === "none" ? ensureLocalUser(db) : null;
  app.decorateRequest("user", null);
  app.addHook("onRequest", async (request) => {
    const bearer = request.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (bearer) {
      request.user = userForAccessToken(db, bearer);
      return;
    }
    const session = request.cookies[SESSION_COOKIE];
    if (session) request.user = userForSession(db, session);
    request.user ??= localUser;
  });

  await app.register(authRoutes, { db, auth });
  await app.register(tokenRoutes, { db });
  await app.register(workspaceRoutes, { db, reposRoot });
  await app.register(repoRoutes, { db, reposRoot });
  await app.register(reposListRoutes, { db, reposRoot });
  await app.register(activityRoutes, { db });
  await app.register(issueRoutes, { db, jobs, story: new StoryService(db, reposRoot, jobs, pipelines) });
  await app.register(runnerRoutes, { db, hub });
  const mission = new MissionService(db, reposRoot, jobs);
  await app.register(jobRoutes, { db, jobs, mission });
  await app.register(mergeRequestRoutes, { db, reposRoot, jobs, pipelines });
  await app.register(pipelineRoutes, { db, pipelines });
  await app.register(missionRoutes, { mission });
  await app.register(worldRoutes, { db, reposRoot, mission, workshops });
  await app.register(workshopRoutes, { db, workshops, jobs });
  await app.register(gitHttpRoutes, { db, reposRoot, pipelines, localUser });

  const serveWeb = webDist !== undefined && existsSync(webDist);
  if (serveWeb) await app.register(fastifyStatic, { root: webDist, wildcard: false });

  app.setNotFoundHandler((request, reply) => {
    // Client-side routes: any non-API GET gets the single-page app.
    if (serveWeb && request.method === "GET" && !request.url.startsWith("/api/")) {
      return reply.sendFile("index.html");
    }
    return reply.code(404).send({ error: "Not found" });
  });

  return app;
}
