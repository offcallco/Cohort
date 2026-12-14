import type { FastifyInstance, FastifyReply } from "fastify";
import { count, eq } from "drizzle-orm";
import { users, type Db } from "@cohort/db";
import { credentials, type Status } from "@cohort/shared";
import {
  SESSION_COOKIE,
  createSession,
  deleteSession,
  hashPassword,
  verifyPassword,
} from "../auth.ts";
import { version } from "../config.ts";
import { parseBody, requireUser } from "../http.ts";

// Bots are created automatically, so only human accounts count towards setup.
const userCount = (db: Db) => db.select({ n: count() }).from(users).where(eq(users.kind, "human")).get()?.n ?? 0;

function startSession(db: Db, reply: FastifyReply, userId: number) {
  const { token, expiresAt } = createSession(db, userId);
  reply.setCookie(SESSION_COOKIE, token, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    expires: expiresAt,
  });
}

export async function authRoutes(app: FastifyInstance, { db, auth }: { db: Db; auth: Status["auth"] }) {
  app.get("/api/status", async (request): Promise<Status> => ({
    setupRequired: auth === "password" && userCount(db) === 0,
    auth,
    user: request.user,
    version,
  }));

  // Creates the first (and, for now, only) account. Refused once an account exists.
  app.post("/api/setup", async (request, reply) => {
    const body = parseBody(credentials, request.body, reply);
    if (!body) return;
    if (userCount(db) > 0) return reply.code(409).send({ error: "Cohort is already set up" });
    if (db.select({ id: users.id }).from(users).where(eq(users.username, body.username)).get()) {
      return reply.code(400).send({ error: "That username is reserved" });
    }
    const user = db
      .insert(users)
      .values({ username: body.username, passwordHash: await hashPassword(body.password) })
      .returning({ id: users.id, username: users.username, kind: users.kind })
      .get();
    startSession(db, reply, user.id);
    return reply.code(201).send({ user });
  });

  app.post("/api/login", async (request, reply) => {
    const body = parseBody(credentials, request.body, reply);
    if (!body) return;
    const user = db.select().from(users).where(eq(users.username, body.username)).get();
    if (!user || user.kind !== "human" || !(await verifyPassword(body.password, user.passwordHash))) {
      return reply.code(401).send({ error: "Wrong username or password" });
    }
    startSession(db, reply, user.id);
    return { user: { id: user.id, username: user.username, kind: user.kind } };
  });

  app.post("/api/logout", async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE];
    if (token) deleteSession(db, token);
    reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return reply.code(204).send();
  });

  app.get("/api/me", { preHandler: requireUser }, async (request) => ({ user: request.user }));
}
