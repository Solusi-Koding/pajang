import { cleanupOrphanUploads } from "./cleanup.server";
import { expireOrders } from "./orders.server";
import { remindAbandoned } from "./reminders.server";

const EVERY = 15 * 60_000;
let nextCheck = 0;

async function claim(env: Env, name: string, every: number, now: number) {
  // The conditional upsert lets exactly one isolate win each window.
  const r = await env.DB.prepare(
    "INSERT INTO job_runs (name, last_run) VALUES (?1, ?2) ON CONFLICT(name) DO UPDATE SET last_run = ?2 WHERE last_run <= ?2 - ?3",
  )
    .bind(name, now, every)
    .run();
  return r.meta.changes > 0;
}

export async function runMaintenance(env: Env, now = Date.now()) {
  const jobs: Promise<unknown>[] = [];
  if (await claim(env, "tick", EVERY, now)) jobs.push(expireOrders(env), remindAbandoned(env, now));
  if (await claim(env, "sweep", 24 * 3600_000, now)) jobs.push(cleanupOrphanUploads(env));
  await Promise.all(jobs);
}

// Cron slots are capped on the free plan, so requests also drive the periodic jobs.
export function maybeRunMaintenance(env: Env, ctx: ExecutionContext) {
  const now = Date.now();
  if (now < nextCheck) return;
  nextCheck = now + 60_000;
  ctx.waitUntil(runMaintenance(env, now).catch((e) => console.error("maintenance", e)));
}
