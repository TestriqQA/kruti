// docker/cron-runner.mjs
//
// The AWS box's stand-in for Vercel Cron.
//
// On Vercel the platform calls /api/cron/* on the schedules in vercel.json. On
// the box nothing does that, so this process does: it runs as its own compose
// service (same image as the app, different command), wakes at the top of
// every minute, and GETs each route whose schedule matches - with the same
// `Authorization: Bearer ${CRON_SECRET}` header Vercel sends, so the routes
// need no change.
//
// Schedules are READ from vercel.json, not copied, so the two platforms can
// never disagree about when a job runs. Vercel evaluates them in UTC and so
// does this (getUTC*), whatever timezone the box itself is set to.
//
// CRON_ENABLED must be exactly "true" for anything to fire, and it is off by
// default on purpose: while Vercel production is live, a second scheduler on
// the same database publishes every due post twice. One scheduler at a time -
// turn this on only when Vercel's crons are turned off (DEPLOY.md, "Cutover").
//
// Every non-2xx is logged as FAILED. A 401 from the staging gate once made all
// crons fail silently for days (see lib/staging-gate.ts); here it is the
// loudest line in `docker compose logs cron`.
//
//   node docker/cron-runner.mjs                run the scheduler
//   node docker/cron-runner.mjs --next         print each job's next run, UTC and IST
//   node docker/cron-runner.mjs --healthcheck  exit 0 if the loop ticked recently

import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const HEARTBEAT_FILE = "/tmp/cron-heartbeat";
// Ticks are a minute apart; two missed ones means the loop is stuck.
const HEARTBEAT_MAX_AGE_MS = 150_000;

// ─── Cron expressions ────────────────────────────────────────────────────────
// The five classic fields. Supports *, n, a-b, lists (a,b) and steps (*/n,
// a-b/n) - everything vercel.json uses, and an error for anything else rather
// than a guess.

const FIELDS = [
  { name: "minute", min: 0, max: 59 },
  { name: "hour", min: 0, max: 23 },
  { name: "day-of-month", min: 1, max: 31 },
  { name: "month", min: 1, max: 12 },
  { name: "day-of-week", min: 0, max: 7 },
];

const PART = /^(\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/;

function parseField(text, { name, min, max }) {
  const values = new Set();
  for (const part of text.split(",")) {
    const m = PART.exec(part);
    if (!m) throw new Error(`bad ${name} field "${text}"`);
    const step = m[4] === undefined ? 1 : Number(m[4]);
    const lo = m[1] === "*" ? min : Number(m[2]);
    // "5/15" means "from 5, every 15" - a bare start with a step runs to max.
    const hi = m[1] === "*" ? max : m[3] !== undefined ? Number(m[3]) : m[4] !== undefined ? max : lo;
    if (lo < min || hi > max || lo > hi || step < 1) {
      throw new Error(`bad ${name} field "${text}" (allowed ${min}-${max})`);
    }
    for (let v = lo; v <= hi; v += step) values.add(v);
  }
  return values;
}

function parseSchedule(expr) {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) throw new Error(`"${expr}" must have 5 fields`);
  const [minute, hour, dom, month, dow] = parts.map((p, i) => parseField(p, FIELDS[i]));
  if (dow.has(7)) dow.add(0); // 0 and 7 are both Sunday
  return {
    minute,
    hour,
    dom,
    month,
    dow,
    domRestricted: !parts[2].startsWith("*"),
    dowRestricted: !parts[4].startsWith("*"),
  };
}

function matches(s, d) {
  if (!s.minute.has(d.getUTCMinutes())) return false;
  if (!s.hour.has(d.getUTCHours())) return false;
  if (!s.month.has(d.getUTCMonth() + 1)) return false;
  const domOk = s.dom.has(d.getUTCDate());
  const dowOk = s.dow.has(d.getUTCDay());
  // Classic cron rule: when BOTH day fields are restricted, either may match.
  if (s.domRestricted && s.dowRestricted) return domOk || dowOk;
  return domOk && dowOk;
}

function nextRun(s, from) {
  const d = new Date(from);
  d.setUTCSeconds(0, 0);
  // A year of minutes covers every schedule five fields can express.
  for (let i = 0; i < 366 * 24 * 60; i++) {
    d.setUTCMinutes(d.getUTCMinutes() + 1);
    if (matches(s, d)) return d;
  }
  return null;
}

// ─── Jobs ────────────────────────────────────────────────────────────────────

function loadJobs() {
  const config = JSON.parse(readFileSync(join(process.cwd(), "vercel.json"), "utf8"));
  return (config.crons ?? []).map(({ path, schedule }) => ({
    route: path,
    schedule,
    parsed: parseSchedule(schedule),
  }));
}

const stamp = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
const log = (msg) => console.log(`${stamp()} [cron] ${msg}`);
const fail = (msg) => console.error(`${stamp()} [cron] FAILED ${msg}`);

// ─── Modes ───────────────────────────────────────────────────────────────────

function healthcheck() {
  try {
    const age = Date.now() - statSync(HEARTBEAT_FILE).mtimeMs;
    process.exit(age < HEARTBEAT_MAX_AGE_MS ? 0 : 1);
  } catch {
    process.exit(1);
  }
}

function printNext() {
  const ist = (d) =>
    d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
  const now = Date.now();
  for (const job of loadJobs()) {
    const at = nextRun(job.parsed, now);
    const when = at ? `${at.toISOString().slice(0, 16)}Z  =  ${ist(at)} IST` : "never";
    console.log(`${job.schedule.padEnd(14)} ${job.route.padEnd(28)} next: ${when}`);
  }
}

function runScheduler() {
  const enabled = process.env.CRON_ENABLED === "true";
  const secret = process.env.CRON_SECRET;
  const target = (process.env.CRON_TARGET || "http://kruti:3000").replace(/\/+$/, "");
  const timeoutMs = Number(process.env.CRON_TIMEOUT_MS) || 300_000;

  if (enabled && !secret) {
    fail("CRON_SECRET is not set - every route would answer 401. Not starting.");
    process.exit(1);
  }

  // Parse everything up front: a typo in vercel.json should stop the container
  // where `docker compose ps` shows it, not skip one job quietly forever.
  const jobs = loadJobs();
  log(`${jobs.length} schedules from vercel.json (UTC) -> ${target}`);
  for (const job of jobs) log(`  ${job.schedule.padEnd(14)} ${job.route}`);
  log(
    enabled
      ? "ENABLED - routes will be called on schedule."
      : 'DISABLED - CRON_ENABLED is not "true", so nothing will be called. Expected until cutover.',
  );

  const running = new Set();

  async function run(job) {
    // A slow run must not overlap with the next tick's run of the same job -
    // two auto-posts at once could pick up the same due post.
    if (running.has(job.route)) {
      log(`${job.route} still running from an earlier tick - skipped this one`);
      return;
    }
    running.add(job.route);
    const started = Date.now();
    try {
      const res = await fetch(target + job.route, {
        headers: { authorization: `Bearer ${secret}`, "user-agent": "kruti-cron/1.0" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      const ms = Date.now() - started;
      if (res.ok) {
        // A job that is switched off still answers 200 (lib/image-cleanup.ts).
        const off = (await res.text()).includes('"skipped":"disabled"');
        log(`${job.route} -> ${res.status} in ${ms}ms${off ? " - turned OFF on this deployment, nothing done" : ""}`);
      } else {
        const body = (await res.text()).slice(0, 300).replace(/\s+/g, " ").trim();
        fail(`${job.route} -> ${res.status} in ${ms}ms: ${body}`);
      }
    } catch (err) {
      const why = err?.cause?.code ?? err?.name ?? "error";
      fail(`${job.route} after ${Date.now() - started}ms: ${why} ${err?.message ?? ""}`);
    } finally {
      running.delete(job.route);
    }
  }

  function beat() {
    try {
      writeFileSync(HEARTBEAT_FILE, String(Date.now()));
    } catch {
      // A read-only /tmp only costs the healthcheck, never the schedule.
    }
  }

  function scheduleTick() {
    // Wake just past the next minute boundary so getUTCMinutes() reads the new
    // minute. setTimeout can fire late but never early.
    setTimeout(tick, 60_000 - (Date.now() % 60_000) + 100);
  }

  function tick() {
    const now = new Date();
    beat();
    if (enabled) {
      for (const job of jobs) if (matches(job.parsed, now)) run(job);
    }
    scheduleTick();
  }

  for (const signal of ["SIGTERM", "SIGINT"]) {
    process.on(signal, () => {
      log(`${signal} - stopping`);
      process.exit(0);
    });
  }

  beat();
  scheduleTick();
}

// Exact arguments only. A typo such as `next` or `--help` must not fall through
// to runScheduler(): inside `docker compose exec cron` after cutover, that is a
// second live scheduler, and a job without a claim step (profile alert emails,
// token refresh) then runs twice - two schedulers, every alert sent twice.
const [arg, ...rest] = process.argv.slice(2);
if (arg === undefined) runScheduler();
else if (arg === "--healthcheck" && rest.length === 0) healthcheck();
else if (arg === "--next" && rest.length === 0) printNext();
else {
  console.error(
    `cron-runner: unknown argument(s) "${process.argv.slice(2).join(" ")}" - use --next or --healthcheck`,
  );
  process.exit(2);
}
