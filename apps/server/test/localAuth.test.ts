import { afterEach, describe, expect, it } from "vitest";
import { users } from "@cohort/db";
import { loadConfig } from "../src/config.ts";
import { createTestApp } from "./helpers.ts";

let cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(cleanups.map((c) => c()));
  cleanups = [];
});

async function localApp(setup?: Parameters<typeof createTestApp>[0]) {
  const t = await createTestApp({ auth: "none", ...setup });
  cleanups.push(t.cleanup);
  return t;
}

describe("sign-in off", () => {
  it("is the default on localhost and can't be used on the network", () => {
    expect(loadConfig({}).auth).toBe("none");
    expect(loadConfig({ COHORT_HOST: "0.0.0.0" }).auth).toBe("password");
    expect(loadConfig({ COHORT_AUTH: "password" }).auth).toBe("password");
    expect(() => loadConfig({ COHORT_HOST: "0.0.0.0", COHORT_AUTH: "none" })).toThrow(/this computer alone/);
    expect(() => loadConfig({ COHORT_AUTH: "off" })).toThrow(/must be "none" or "password"/);
  });

  it("lets you straight in as the local person, without an account", async () => {
    const { app, db } = await localApp();
    const status = (await app.inject({ url: "/api/status" })).json();
    expect(status).toMatchObject({ auth: "none", setupRequired: false, user: { kind: "human" } });
    expect(db.select().from(users).all().filter((u) => u.kind === "human")).toHaveLength(1);

    const created = await app.inject({ method: "POST", url: "/api/workspaces", payload: { name: "Demo", slug: "demo" } });
    expect(created.statusCode).toBe(201);
    // The local person has no password, so they can't be signed in to.
    const login = await app.inject({ method: "POST", url: "/api/login", payload: { username: status.user.username, password: "anything1" } });
    expect(login.statusCode).toBe(401);
  });

  it("refuses changes from other websites", async () => {
    const { app } = await localApp();
    const post = (headers: Record<string, string>) =>
      app.inject({ method: "POST", url: "/api/workspaces", payload: { name: "Demo", slug: "demo" }, headers });
    expect((await post({ origin: "https://evil.example" })).statusCode).toBe(403);
    expect((await post({ "sec-fetch-site": "cross-site" })).statusCode).toBe(403);
    expect((await post({ origin: "null" })).statusCode).toBe(403);
    // Reading a page from a link elsewhere is fine; so is the UI itself, and the dev server.
    expect((await app.inject({ url: "/api/status", headers: { "sec-fetch-site": "cross-site" } })).statusCode).toBe(200);
    expect((await post({ origin: "http://localhost:5173", "sec-fetch-site": "same-site" })).statusCode).toBe(201);
  });

  it("refuses live streams opened from other websites", async () => {
    const { app } = await localApp();
    const res = await app.inject({ url: "/api/runners/connect", headers: { origin: "https://evil.example", upgrade: "websocket" } });
    expect(res.statusCode).toBe(403);
  });

  it("lets git push and pull without a token", async () => {
    const { app } = await localApp();
    await app.inject({ method: "POST", url: "/api/workspaces", payload: { name: "Demo", slug: "demo" } });
    await app.inject({ method: "POST", url: "/api/workspaces/demo/projects", payload: { name: "App", slug: "app" } });
    const refs = await app.inject({ url: "/demo/app.git/info/refs?service=git-receive-pack" });
    expect(refs.statusCode).toBe(200);
    // A wrong token is still wrong.
    const bad = await app.inject({
      url: "/demo/app.git/info/refs?service=git-upload-pack",
      headers: { authorization: `Basic ${Buffer.from("x:cohort_nope").toString("base64")}` },
    });
    expect(bad.statusCode).toBe(401);
  });

  it("keeps sign-in on by default for tests and network installs", async () => {
    const t = await createTestApp();
    cleanups.push(t.cleanup);
    expect((await t.app.inject({ url: "/api/status" })).json()).toMatchObject({ auth: "password", setupRequired: true, user: null });
    expect((await t.app.inject({ url: "/demo/app.git/info/refs?service=git-upload-pack" })).statusCode).toBe(401);
  });
});
