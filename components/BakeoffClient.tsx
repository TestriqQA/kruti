"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * DEV ONLY. The bake-off console: create a run, draw its images, rate them
 * blind, read the results. All state lives on local disk via /api/dev/bakeoff.
 */

type Engine = "gemini" | "recraft-v4.1-flash" | "z-image-turbo";
const ENGINES: Engine[] = ["gemini", "recraft-v4.1-flash", "z-image-turbo"];
const ENGINE_LABEL: Record<Engine, string> = {
  gemini: "Gemini 3.1 Flash Image (today)",
  "recraft-v4.1-flash": "Recraft V4.1 Flash",
  "z-image-turbo": "Z-Image Turbo",
};

interface Pair {
  postId: string;
  styleId: string;
}
interface Config {
  runId: string;
  createdAt: string;
  engines: Engine[];
  runs: number;
  pairs: Pair[];
}
interface Cell {
  pairKey: string;
  engine: Engine;
  run: number;
  ok: boolean;
  error?: string;
  ms: number;
  usd: number;
  file?: string;
}
interface Brief {
  pairKey: string;
  styleId: string;
  styleLabel: string;
  title: string;
  excerpt: string;
  headline: string;
}
interface CellScore {
  graphic?: number;
  text?: number;
  match?: number;
  wouldPost?: boolean;
  misspell?: boolean;
}
interface Rating {
  rater: string;
  cells: Record<string, CellScore>;
  variety: Record<string, "same" | "different">;
}
interface RunState {
  config: Config;
  blind: Record<string, Record<string, Engine>>;
  cells: Record<string, Cell>;
  briefs: Record<string, Brief>;
  ratings: Rating[];
}

const pairKeyOf = (p: Pair) => `${p.postId}__${p.styleId}`;
const cellKeyOf = (pairKey: string, engine: string, run: number) => `${pairKey}__${engine}__r${run}`;
const usd = (n: number) => `$${n.toFixed(3)}`;
// Rough per-image cost, for the "before you press Start" estimate only.
const EST_USD: Record<Engine, number> = { gemini: 0.101, "recraft-v4.1-flash": 0.007, "z-image-turbo": 0.0052 };

async function api<T>(init?: { method?: string; body?: unknown; query?: string }): Promise<T> {
  const res = await fetch(`/api/dev/bakeoff${init?.query ?? ""}`, {
    method: init?.method ?? "GET",
    headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    body: init?.body ? JSON.stringify(init.body) : undefined,
    // Signed out, middleware answers with a redirect to /login. Followed, that
    // is an HTML page that parses as nothing and reads as an empty success.
    redirect: "manual",
  });
  if (res.type === "opaqueredirect") {
    throw new Error("You are signed out. Sign in at /login in this browser, then reload this page.");
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json as T;
}

export default function BakeoffClient() {
  const [runs, setRuns] = useState<string[]>([]);
  const [presets, setPresets] = useState<{ name: string; config: unknown }[]>([]);
  const [runId, setRunId] = useState<string>("");
  const [state, setState] = useState<RunState | null>(null);
  const [tab, setTab] = useState<"generate" | "rate" | "results">("generate");
  const [error, setError] = useState<string>("");

  const loadList = useCallback(async () => {
    const out = await api<{ runs: string[]; presets: { name: string; config: unknown }[] }>();
    setRuns(out.runs);
    setPresets(out.presets);
    return out;
  }, []);

  const loadRun = useCallback(async (id: string) => {
    if (!id) return setState(null);
    setState(await api<RunState>({ query: `?run=${encodeURIComponent(id)}` }));
  }, []);

  useEffect(() => {
    loadList()
      .then((out) => out.runs[0] && setRunId((cur) => cur || out.runs[0]))
      .catch((e) => setError(e.message));
  }, [loadList]);

  useEffect(() => {
    loadRun(runId).catch((e) => setError(e.message));
  }, [runId, loadRun]);

  return (
    <div className="mx-auto max-w-6xl p-6 text-sm text-gray-900">
      <h1 className="text-2xl font-bold">Image bake-off</h1>
      <p className="mt-1 text-gray-600">
        Same prompt, several image models, rated blind. Dev only - images stay in <code>./bakeoff</code> on this
        machine and never touch Blob.
      </p>
      {error && (
        <div className="mt-3 rounded border border-red-300 bg-red-50 p-3 text-red-800">
          {error}{" "}
          <button className="underline" onClick={() => setError("")}>
            Dismiss
          </button>
        </div>
      )}

      <NewRun
        presets={presets}
        onCreated={async (id) => {
          await loadList();
          setRunId(id);
          setTab("generate");
        }}
        onError={setError}
      />

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <label className="font-semibold" htmlFor="run-select">
          Run
        </label>
        <select
          id="run-select"
          className="rounded border px-2 py-1"
          value={runId}
          onChange={(e) => setRunId(e.target.value)}
        >
          <option value="">Choose a run…</option>
          {runs.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        {state && (
          <div className="flex gap-2">
            {(["generate", "rate", "results"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`rounded border px-3 py-1 ${tab === t ? "bg-gray-900 text-white" : "bg-white"}`}
              >
                {t === "generate" ? "1. Generate images" : t === "rate" ? "2. Rate (blind)" : "3. Results"}
              </button>
            ))}
          </div>
        )}
      </div>

      {state && tab === "generate" && (
        <Generate state={state} reload={() => loadRun(runId)} onError={setError} />
      )}
      {state && tab === "rate" && <Rate state={state} onError={setError} />}
      {state && tab === "results" && <Results state={state} reload={() => loadRun(runId)} />}
    </div>
  );
}

function NewRun({
  presets,
  onCreated,
  onError,
}: {
  presets: { name: string; config: unknown }[];
  onCreated: (runId: string) => void;
  onError: (m: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [engines, setEngines] = useState<Engine[]>(ENGINES);
  const [runs, setRuns] = useState(2);
  const [busy, setBusy] = useState(false);

  const parsed = useMemo(() => {
    try {
      const v = JSON.parse(text);
      const pairs: Pair[] = Array.isArray(v) ? v : v?.pairs;
      return Array.isArray(pairs) ? pairs : null;
    } catch {
      return null;
    }
  }, [text]);
  const estimate = (parsed?.length ?? 0) * runs * engines.reduce((s, e) => s + EST_USD[e], 0);

  return (
    <div className="mt-4 rounded border bg-gray-50 p-4">
      <button className="font-semibold underline" onClick={() => setOpen(!open)}>
        {open ? "Hide" : "Start a new run"}
      </button>
      {open && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span>Load a preset from ./bakeoff:</span>
            {presets.length === 0 && <span className="text-gray-500">none found</span>}
            {presets.map((p) => (
              <button
                key={p.name}
                className="rounded border bg-white px-2 py-1"
                onClick={() => setText(JSON.stringify(p.config, null, 2))}
              >
                {p.name}
              </button>
            ))}
          </div>
          <label className="block">
            <span className="font-semibold">Pairs</span> - JSON list of {"{ postId, styleId }"} (your own posts only)
            <textarea
              className="mt-1 h-48 w-full rounded border p-2 font-mono text-xs"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder='[{"postId":"...","styleId":"infographic"}]'
            />
          </label>
          <fieldset className="flex flex-wrap gap-4">
            <legend className="font-semibold">Engines</legend>
            {ENGINES.map((e) => (
              <label key={e} className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={engines.includes(e)}
                  onChange={(ev) =>
                    setEngines(ev.target.checked ? [...engines, e] : engines.filter((x) => x !== e))
                  }
                />
                {ENGINE_LABEL[e]}
              </label>
            ))}
          </fieldset>
          <label className="flex items-center gap-2">
            <span className="font-semibold">Runs per image</span>
            <select className="rounded border px-2 py-1" value={runs} onChange={(e) => setRuns(Number(e.target.value))}>
              {[1, 2, 3].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <span className="text-gray-500">(2 lets raters judge variety)</span>
          </label>
          <div className="flex items-center gap-3">
            <button
              disabled={!parsed || busy || engines.length === 0}
              className="rounded bg-gray-900 px-4 py-2 font-semibold text-white disabled:opacity-40"
              onClick={async () => {
                setBusy(true);
                try {
                  const c = await api<Config>({ method: "POST", body: { action: "create", pairs: parsed, engines, runs } });
                  setOpen(false);
                  onCreated(c.runId);
                } catch (e) {
                  onError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Create run
            </button>
            <span className="text-gray-600">
              {parsed ? `${parsed.length} pairs × ${engines.length} engines × ${runs} runs` : "Paste valid JSON"} · est.{" "}
              {usd(estimate)} (no images are drawn until you press Start)
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function Generate({ state, reload, onError }: { state: RunState; reload: () => Promise<void>; onError: (m: string) => void }) {
  const { config, cells } = state;
  const [running, setRunning] = useState(false);
  const stopRef = useRef(false);

  const all = useMemo(() => {
    const out: { pairKey: string; engine: Engine; n: number }[] = [];
    for (const p of config.pairs)
      for (const engine of config.engines)
        for (let n = 1; n <= config.runs; n++) out.push({ pairKey: pairKeyOf(p), engine, n });
    return out;
  }, [config]);

  const done = all.filter((c) => cells[cellKeyOf(c.pairKey, c.engine, c.n)]?.ok);
  const failed = all.filter((c) => {
    const x = cells[cellKeyOf(c.pairKey, c.engine, c.n)];
    return x && !x.ok;
  });
  const todo = all.filter((c) => !cells[cellKeyOf(c.pairKey, c.engine, c.n)]?.ok);
  const spent = Object.values(cells).reduce((s, c) => s + (c.ok ? c.usd : 0), 0);
  const remaining = todo.reduce((s, c) => s + EST_USD[c.engine], 0);

  async function start(only?: Engine) {
    stopRef.current = false;
    setRunning(true);
    const queue = todo.filter((c) => !only || c.engine === only);
    // Three at a time: enough to finish in reasonable time, few enough not to
    // trip any provider's rate limit.
    const worker = async () => {
      while (queue.length && !stopRef.current) {
        const c = queue.shift()!;
        try {
          await api({ method: "POST", body: { action: "cell", run: config.runId, pairKey: c.pairKey, engine: c.engine, n: c.n } });
        } catch (e) {
          onError((e as Error).message);
        }
        await reload();
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setRunning(false);
  }

  return (
    <div className="mt-4 space-y-4">
      <div className="rounded border p-4">
        <div>
          <b>{done.length}</b> of {all.length} images ready · <b>{failed.length}</b> failed · spent <b>{usd(spent)}</b> ·
          remaining est. {usd(remaining)}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            disabled={running || todo.length === 0}
            className="rounded bg-gray-900 px-4 py-2 font-semibold text-white disabled:opacity-40"
            onClick={() => start()}
          >
            Start - draw all missing images ({todo.length})
          </button>
          {config.engines.map((e) => (
            <button
              key={e}
              disabled={running || !todo.some((c) => c.engine === e)}
              className="rounded border px-3 py-2 disabled:opacity-40"
              onClick={() => start(e)}
            >
              Only {ENGINE_LABEL[e]}
            </button>
          ))}
          <button
            disabled={!running}
            className="rounded border border-red-400 px-3 py-2 text-red-700 disabled:opacity-40"
            onClick={() => (stopRef.current = true)}
          >
            Stop after current images
          </button>
        </div>
      </div>

      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="bg-gray-100 text-left">
            <th className="border p-2">Post / style</th>
            {config.engines.map((e) => (
              <th key={e} className="border p-2">
                {ENGINE_LABEL[e]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {config.pairs.map((p) => {
            const pk = pairKeyOf(p);
            const b = state.briefs[pk];
            return (
              <tr key={pk}>
                <td className="border p-2">
                  <div className="font-semibold">{b?.title ?? p.postId}</div>
                  <div className="text-gray-500">{b?.styleLabel ?? p.styleId}</div>
                </td>
                {config.engines.map((e) => (
                  <td key={e} className="border p-2">
                    {Array.from({ length: config.runs }, (_, i) => {
                      const c = cells[cellKeyOf(pk, e, i + 1)];
                      return (
                        <div key={i} title={c?.error}>
                          Run {i + 1}:{" "}
                          {!c ? (
                            <span className="text-gray-400">not yet</span>
                          ) : c.ok ? (
                            <span className="text-green-700">ready · {(c.ms / 1000).toFixed(1)}s</span>
                          ) : (
                            <span className="text-red-700">failed - {c.error}</span>
                          )}
                        </div>
                      );
                    })}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ScoreSelect({ label, value, onChange }: { label: string; value?: number; onChange: (v?: number) => void }) {
  return (
    <label className="flex items-center justify-between gap-2">
      <span>{label}</span>
      <select
        className="rounded border px-1 py-0.5"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value ? Number(e.target.value) : undefined)}
      >
        <option value="">–</option>
        {[1, 2, 3, 4, 5].map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </label>
  );
}

function Rate({ state, onError }: { state: RunState; onError: (m: string) => void }) {
  const { config, cells, briefs, blind } = state;
  const [rater, setRater] = useState("");
  const [rating, setRating] = useState<Rating | null>(null);
  const [saved, setSaved] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    setRater(localStorage.getItem("bakeoff-rater") ?? "");
  }, []);

  function begin() {
    const name = rater.trim();
    if (!name) return;
    localStorage.setItem("bakeoff-rater", name);
    const existing = state.ratings.find((r) => r.rater.toLowerCase() === name.toLowerCase());
    setRating(existing ?? { rater: name, cells: {}, variety: {} });
  }

  function update(next: Rating) {
    setRating(next);
    setSaved("Saving…");
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        await api({ method: "POST", body: { action: "rate", run: config.runId, rating: next } });
        setSaved("Saved");
      } catch (e) {
        setSaved("");
        onError((e as Error).message);
      }
    }, 600);
  }

  if (!rating) {
    return (
      <div className="mt-4 max-w-md space-y-3 rounded border p-4">
        <p>
          Rate every picture without knowing which model drew it. Columns are shuffled per post (A, B, C). Please do
          not open <b>Results</b> until you are done.
        </p>
        <label className="block">
          <span className="font-semibold">Your name</span>
          <input className="mt-1 w-full rounded border px-2 py-1" value={rater} onChange={(e) => setRater(e.target.value)} />
        </label>
        <button className="rounded bg-gray-900 px-4 py-2 font-semibold text-white" onClick={begin} disabled={!rater.trim()}>
          Start rating
        </button>
      </div>
    );
  }

  const total = Object.values(cells).filter((c) => c.ok).length;
  const rated = Object.values(rating.cells).filter((s) => s.graphic && s.text && s.match).length;

  return (
    <div className="mt-4 space-y-6">
      <div className="sticky top-0 z-10 rounded border bg-white p-3 shadow-sm">
        Rating as <b>{rating.rater}</b> · {rated} of {total} pictures scored · <span className="text-gray-500">{saved}</span>
        <div className="mt-1 text-xs text-gray-600">
          Graphic: a designed graphic, not a stock photo with a headline · Text: every word correct and readable ·
          Match: says what the post says · Would post: would you put this on your LinkedIn? · Spelling mistake: any
          misspelled or garbled word.
        </div>
      </div>

      {config.pairs.map((p) => {
        const pk = pairKeyOf(p);
        const b = briefs[pk];
        const letters = Object.entries(blind[pk] ?? {}).sort(([a], [z]) => a.localeCompare(z));
        return (
          <section key={pk} className="rounded border p-4">
            <h2 className="text-base font-bold">{b?.title ?? p.postId}</h2>
            <div className="text-gray-500">Style: {b?.styleLabel ?? p.styleId}</div>
            {b && (
              <details className="mt-1">
                <summary className="cursor-pointer text-gray-700">Read the post</summary>
                <p className="mt-1 whitespace-pre-wrap text-gray-700">{b.excerpt}…</p>
              </details>
            )}
            <div className="mt-3 grid gap-4 md:grid-cols-3">
              {letters.map(([letter, engine]) => {
                const vk = `${pk}__${engine}`;
                return (
                  <div key={letter} className="rounded border p-2">
                    <div className="mb-2 text-lg font-bold">Option {letter}</div>
                    {Array.from({ length: config.runs }, (_, i) => {
                      const ck = cellKeyOf(pk, engine, i + 1);
                      const c = cells[ck];
                      const s = rating.cells[ck] ?? {};
                      const set = (patch: CellScore) =>
                        update({ ...rating, cells: { ...rating.cells, [ck]: { ...s, ...patch } } });
                      return (
                        <div key={i} className="mb-3 border-b pb-3 last:border-0">
                          <div className="text-xs text-gray-500">Picture {i + 1}</div>
                          {c?.ok && c.file ? (
                            <a
                              href={`/api/dev/bakeoff/image?run=${config.runId}&file=${c.file}`}
                              target="_blank"
                              rel="noreferrer"
                              title="Open full size"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={`/api/dev/bakeoff/image?run=${config.runId}&file=${c.file}`}
                                alt={`Option ${letter}, picture ${i + 1}`}
                                className="w-full rounded"
                              />
                            </a>
                          ) : (
                            <div className="flex h-40 items-center justify-center rounded bg-gray-100 text-gray-500">
                              {c ? "This one failed to generate" : "Not generated yet"}
                            </div>
                          )}
                          {c?.ok && (
                            <div className="mt-2 space-y-1">
                              <ScoreSelect label="Graphic (1-5)" value={s.graphic} onChange={(v) => set({ graphic: v })} />
                              <ScoreSelect label="Text (1-5)" value={s.text} onChange={(v) => set({ text: v })} />
                              <ScoreSelect label="Match (1-5)" value={s.match} onChange={(v) => set({ match: v })} />
                              <label className="flex items-center gap-2">
                                <input type="checkbox" checked={!!s.wouldPost} onChange={(e) => set({ wouldPost: e.target.checked })} />
                                Would post this
                              </label>
                              <label className="flex items-center gap-2 text-red-700">
                                <input type="checkbox" checked={!!s.misspell} onChange={(e) => set({ misspell: e.target.checked })} />
                                Spelling mistake
                              </label>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {config.runs > 1 && (
                      <fieldset className="mt-1">
                        <legend className="font-semibold">Pictures of Option {letter} look…</legend>
                        {(["same", "different"] as const).map((v) => (
                          <label key={v} className="mr-3">
                            <input
                              type="radio"
                              name={vk}
                              checked={rating.variety[vk] === v}
                              onChange={() => update({ ...rating, variety: { ...rating.variety, [vk]: v } })}
                            />{" "}
                            {v === "same" ? "nearly the same" : "clearly different"}
                          </label>
                        ))}
                      </fieldset>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

interface Agg {
  n: number;
  graphic: number[];
  text: number[];
  match: number[];
  would: number;
  misspell: number;
  varietyDiff: number;
  varietyN: number;
  ms: number[];
  usd: number;
  imgs: number;
  fails: number;
}
const avg = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN);
const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : "–");
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");

function Results({ state, reload }: { state: RunState; reload: () => Promise<void> }) {
  const { config, cells, ratings, briefs } = state;

  // Ratings are saved from the Rate tab without touching this state, so read
  // them fresh whenever Results is opened.
  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const table = useMemo(() => {
    // style -> engine -> aggregate, plus an "All styles" row.
    const out = new Map<string, Map<Engine, Agg>>();
    const get = (style: string, e: Engine) => {
      if (!out.has(style)) out.set(style, new Map());
      const m = out.get(style)!;
      if (!m.has(e))
        m.set(e, { n: 0, graphic: [], text: [], match: [], would: 0, misspell: 0, varietyDiff: 0, varietyN: 0, ms: [], usd: 0, imgs: 0, fails: 0 });
      return m.get(e)!;
    };
    for (const p of config.pairs) {
      const pk = pairKeyOf(p);
      for (const style of [briefs[pk]?.styleLabel ?? p.styleId, "All styles"]) {
        for (const e of config.engines) {
          const a = get(style, e);
          for (let n = 1; n <= config.runs; n++) {
            const ck = cellKeyOf(pk, e, n);
            const c = cells[ck];
            if (c?.ok) {
              a.imgs++;
              a.ms.push(c.ms);
              a.usd += c.usd;
            } else if (c) a.fails++;
            for (const r of ratings) {
              const s = r.cells[ck];
              if (!s || !(s.graphic || s.text || s.match)) continue;
              a.n++;
              if (s.graphic) a.graphic.push(s.graphic);
              if (s.text) a.text.push(s.text);
              if (s.match) a.match.push(s.match);
              if (s.wouldPost) a.would++;
              if (s.misspell) a.misspell++;
            }
          }
          for (const r of ratings) {
            const v = r.variety[`${pk}__${e}`];
            if (v) {
              a.varietyN++;
              if (v === "different") a.varietyDiff++;
            }
          }
        }
      }
    }
    return out;
  }, [config, cells, ratings, briefs]);

  // Suggested engine per style: the cheapest whose text score is >= 3.5 and
  // whose "would post" rate is within 10 points of the best. A pointer for the
  // discussion, not a verdict - the sample is small.
  function suggest(m: Map<Engine, Agg>): string {
    const rows = config.engines.map((e) => ({ e, a: m.get(e)! })).filter((r) => r.a && r.a.n > 0);
    if (rows.length === 0) return "not rated yet";
    const would = (a: Agg) => a.would / a.n;
    const best = Math.max(...rows.map((r) => would(r.a)));
    const ok = rows
      .filter((r) => avg(r.a.text) >= 3.5 && would(r.a) >= best - 0.1)
      .sort((x, y) => EST_USD[x.e] - EST_USD[y.e]);
    return ok[0] ? ENGINE_LABEL[ok[0].e] : "none passes the text bar";
  }

  return (
    <div className="mt-4 space-y-4">
      <div className="flex items-center gap-3">
        <span>
          {ratings.length} rater(s): {ratings.map((r) => r.rater).join(", ") || "none yet"}
        </span>
        <button className="rounded border px-3 py-1" onClick={() => reload()}>
          Refresh
        </button>
      </div>
      {Array.from(table.entries())
        .sort(([a], [b]) => (a === "All styles" ? -1 : b === "All styles" ? 1 : a.localeCompare(b)))
        .map(([style, m]) => (
          <section key={style} className="rounded border p-3">
            <h2 className="font-bold">
              {style} <span className="font-normal text-gray-600">- suggested: {suggest(m)}</span>
            </h2>
            <table className="mt-2 w-full border-collapse text-xs">
              <thead>
                <tr className="bg-gray-100 text-left">
                  {["Engine", "Scores", "Graphic", "Text", "Match", "Would post", "Spelling mistakes", "Runs differ", "Avg time", "Spent", "Failed"].map((h) => (
                    <th key={h} className="border p-1">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {config.engines.map((e) => {
                  const a = m.get(e);
                  if (!a) return null;
                  return (
                    <tr key={e}>
                      <td className="border p-1 font-semibold">{ENGINE_LABEL[e]}</td>
                      <td className="border p-1">{a.n}</td>
                      <td className="border p-1">{fmt(avg(a.graphic))}</td>
                      <td className="border p-1">{fmt(avg(a.text))}</td>
                      <td className="border p-1">{fmt(avg(a.match))}</td>
                      <td className="border p-1">{pct(a.would, a.n)}</td>
                      <td className="border p-1">{pct(a.misspell, a.n)}</td>
                      <td className="border p-1">{pct(a.varietyDiff, a.varietyN)}</td>
                      <td className="border p-1">{fmt(avg(a.ms) / 1000, 1)}s</td>
                      <td className="border p-1">{usd(a.usd)}</td>
                      <td className="border p-1">{a.fails}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        ))}
    </div>
  );
}
