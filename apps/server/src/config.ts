import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface Config {
  // Root folder for everything Cohort stores: database, repos, runner data.
  home: string;
  host: string;
  port: number;
  // Extra hostnames the server will answer to, besides localhost.
  allowedHosts: string[];
  // "none" skips sign-in. Only allowed when the server is reachable from this computer alone.
  auth: AuthMode;
}

export type AuthMode = "none" | "password";

export const isLoopback = (host: string) => host === "127.0.0.1" || host === "::1" || host === "localhost";

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const host = env.COHORT_HOST ?? "127.0.0.1";
  const auth = env.COHORT_AUTH ?? (isLoopback(host) ? "none" : "password");
  if (auth !== "none" && auth !== "password") throw new Error(`COHORT_AUTH must be "none" or "password", not "${auth}"`);
  if (auth === "none" && !isLoopback(host)) {
    throw new Error(`Sign-in can only be turned off when Cohort listens on this computer alone, not on ${host}. Unset COHORT_AUTH.`);
  }
  return {
    home: env.COHORT_HOME ?? join(homedir(), ".cohort"),
    host,
    auth,
    port: Number(env.COHORT_PORT ?? 7700),
    allowedHosts: (env.COHORT_ALLOWED_HOSTS ?? "")
      .split(",")
      .map((h) => h.trim())
      .filter(Boolean),
  };
}

export const paths = (home: string) => ({
  db: join(home, "cohort.db"),
  repos: join(home, "repos"),
  runner: join(home, "runner"),
  logs: join(home, "logs"),
});

const rootPackage = JSON.parse(
  readFileSync(new URL("../../../package.json", import.meta.url), "utf8"),
) as { version: string };

export const version = rootPackage.version;
