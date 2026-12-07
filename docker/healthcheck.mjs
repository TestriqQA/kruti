// docker/healthcheck.mjs
//
// Container healthcheck for the app: a real page render, not just an open port,
// so a process that is up but failing to render is still reported unhealthy.
//
// /login is used because it renders without a session. The catch is the
// staging gate (lib/staging-gate.ts): on a locked environment /login answers
// 401 to anyone without the Basic credentials - this probe included - and the
// container would be reported unhealthy while serving perfectly. So when the
// gate's variables are set, the probe presents them, exactly as a person types
// them into the browser prompt. Unset (production), it sends nothing extra.

const port = process.env.PORT || 3000;
const user = process.env.STAGING_GATE_USER;
const password = process.env.STAGING_GATE_PASSWORD;

const headers =
  user && password
    ? { authorization: "Basic " + Buffer.from(`${user}:${password}`).toString("base64") }
    : {};

try {
  const res = await fetch(`http://127.0.0.1:${port}/login`, {
    headers,
    signal: AbortSignal.timeout(4000),
  });
  process.exit(res.ok ? 0 : 1);
} catch {
  process.exit(1);
}
