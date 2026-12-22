/**
 * Local harness for the code-rendered image layouts (lib/render-card.tsx).
 *
 * Renders one sample per layout so a change to the type scale, the themes or a
 * layout can be eyeballed across all of them at once, without generating a post
 * or spending a token. There is no other way to see these: the output is a PNG
 * written to Blob storage, so a regression in, say, the comparison panel would
 * otherwise only surface on a real user's post.
 *
 * DEV ONLY. Not linked from anywhere, and 404s in production - the route sits
 * outside APP_ROUTE_PREFIXES in middleware.ts, so it would otherwise be
 * publicly reachable and would let anyone burn CPU rendering images.
 */
import { notFound } from "next/navigation";
import { IMAGE_CATEGORIES, getImageCategory, routeFor } from "@/lib/image-categories";
import { renderDesignedImage, type DesignBrief } from "@/lib/render-card";
import { resolveTheme } from "@/lib/image-themes";
import { specFromFields, toCodeFallbackSpec } from "@/lib/image-spec";
import { buildModelImagePrompt } from "@/lib/imagen";
import { renderVerifiedCode, renderVerifiedSlide, renderVerifiedStandIn } from "@/lib/generation/image-pipeline";
import { browserRendererUrl } from "@/lib/render/browser-client";
import { GUIDE_SAMPLES } from "./guide-samples";
import { DECK_VARIANTS } from "@/lib/render/templates/deck";
import { CHART_SAMPLES, DECK_SAMPLE, MATRIX_SAMPLE, STYLE_SAMPLES } from "./style-samples";
import { samplePhoto } from "./sample-photo";
import { preparePhoto } from "@/lib/render/photo";

export const dynamic = "force-dynamic";

const SAMPLES: Array<{ categoryId: string; brief: DesignBrief; slide?: { index: number; total: number } }> = [
  {
    categoryId: "infographic",
    brief: {
      themeId: "paper",
      headline: "Why Roadmaps Slip",
      subheadline: "Three things that quietly eat every quarter",
      nodes: ["Unscoped Discovery", "Silent Dependencies", "Review Queues"],
      icons: ["search", "branch", "time"],
      notes: [
        "Research with no end date quietly eats the sprint",
        "Teams wait on each other and nobody says so",
        "Finished work sits for days waiting on a reviewer",
      ],
      heroIcon: "roadmap",
      backgroundScene: "An overhead shot of a planning wall in a quiet studio, sticky notes and a marker on warm paper, soft morning light raking across the surface",
      cards: ["Fewer Handoffs", "Clear Owners"],
    },
  },
  {
    categoryId: "flowchart-framework",
    brief: {
      themeId: "ink",
      headline: "The Churn Loop",
      subheadline: "How a missed onboarding step compounds",
      nodes: ["Signup", "No First Win", "Low Usage", "Cancel"],
      icons: ["customer", "failure", "decline", "XCircle"],
      notes: [
        "A new user creates an account",
        "They never reach the first useful result",
        "Logins drop off within two weeks",
        "The renewal is cancelled",
      ],
      heroIcon: "process",
      cards: ["Fix Step Two"],
    },
  },
  {
    categoryId: "mind-map",
    brief: {
      themeId: "mono",
      headline: "What Drives Retention",
      subheadline: "Four forces behind customers who stay",
      // Labels at the brief's 28-character cap and chips that wrap to two
      // rows: the worst case the map's fixed geometry has to fit.
      nodes: ["A Fast First Win In Week One", "Weekly Habit Loops", "Whole Team Adoption Early", "Responsive Human Support"],
      icons: ["target", "time", "team", "message"],
      heroIcon: "growth",
      cards: ["Measure Week One", "Bugs Down Forty Percent", "Zero Rollbacks"],
    },
  },
  // Mind map at 3 and 5 branches: the two slot sets that differ most from 4.
  {
    categoryId: "mind-map",
    brief: {
      themeId: "citrus",
      headline: "A Good Launch",
      subheadline: "Three things every launch needs",
      nodes: ["Clear Story", "Ready Sales Team", "One Metric"],
      icons: ["writing", "sales", "metrics"],
      heroIcon: "launch",
    },
  },
  {
    categoryId: "mind-map",
    brief: {
      themeId: "midnight",
      headline: "The QA Mindset",
      nodes: ["Question Assumptions", "Test The Edges", "Automate Repeats", "Read The Logs", "Talk To Users"],
      icons: ["question", "risk", "automation", "document", "customer"],
      heroIcon: "magic",
    },
  },
  {
    categoryId: "data-chart",
    brief: {
      themeId: "slate",
      headline: "Of Churn Happens In Week One",
      subheadline: "Before anyone has logged in twice",
      bodyText: "63%",
      heroIcon: "decline",
      chart: { kind: "donut", points: [{ label: "Churn in week one", value: 63, display: "63%" }], note: "Share of all cancellations, from our last 12 months" },
      backgroundScene: "A dim product-team room at dusk, an empty chair at a desk lit only by a monitor glow, cool blue light, deep shadow, shallow depth of field",
    },
  },
  {
    categoryId: "quote-card",
    brief: {
      themeId: "clay",
      headline: "On shipping",
      subheadline: "Lesson from three platform rewrites",
      bodyText: "The rewrite was never the risk. Not deciding was.",
      heroIcon: "insight",
      backgroundScene: "A worn wooden workbench with a half-finished build, hand tools laid out neatly, warm low afternoon sun through a dusty window, rich texture",
    },
  },
  {
    categoryId: "playbook-cover",
    brief: {
      themeId: "sage",
      headline: "Before You Ship",
      subheadline: "Five minutes that save a rollback",
      nodes: ["Migration Applied", "Flags Default Off", "Rollback Tested", "Owner On Call"],
      icons: ["data", "tooling", "iterate", "customer"],
      heroIcon: "checklist",
      backgroundScene: "Close overhead of a clean desk before a launch, a notebook, a coffee cup and a closed laptop, calm neutral tones, soft even daylight",
    },
  },
  {
    categoryId: "event-banner",
    brief: {
      themeId: "indigo",
      headline: "We Are Hiring",
      subheadline: "Senior product engineer, remote across IST hours",
      nodes: ["Remote", "Full Time"],
      icons: ["global", "time"],
      heroIcon: "hiring",
      cards: ["Apply Now"],
    },
  },
  {
    categoryId: "social-screenshot",
    brief: {
      themeId: "teal",
      headline: "On review queues",
      subheadline: "2 hours ago",
      bodyText: "Your PR review time is a product decision. Treat a two-day queue as a two-day outage.",
      heroIcon: "code",
    },
  },
  {
    categoryId: "before-after",
    brief: {
      themeId: "block",
      headline: "Standup, Rebuilt",
      subheadline: "Same meeting, fifteen minutes shorter",
      nodes: ["Round-robin updates", "Blockers only, written first"],
      icons: ["team", "writing"],
      heroIcon: "process",
    },
  },
  // Brief-supplied side labels: a myth/fact post must not say BEFORE/AFTER.
  {
    categoryId: "before-after",
    brief: {
      themeId: "arctic",
      headline: "Testing Myths",
      subheadline: "What slows teams down is rarely the tests",
      nodes: ["More tests slow releases", "Flaky tests slow releases"],
      icons: ["speed", "risk"],
      heroIcon: "insight",
      sideLabels: ["Myth", "Fact"],
    },
  },
  {
    categoryId: "data-chart",
    brief: {
      themeId: "ink",
      headline: "Review Time Per PR",
      subheadline: "Hours from open to first review, by team",
      heroIcon: "time",
      chart: {
        kind: "bar",
        points: [
          { label: "Platform", value: 31, display: "31h" },
          { label: "Payments", value: 18, display: "18h" },
          { label: "Mobile", value: 9, display: "9h" },
          { label: "Growth", value: 4, display: "4h" },
        ],
        note: "Median over the last quarter",
      },
    },
  },
  {
    categoryId: "data-chart",
    brief: {
      themeId: "paper",
      headline: "Weekly Signups",
      subheadline: "After we cut onboarding from 7 steps to 3",
      heroIcon: "growth",
      chart: {
        kind: "line",
        points: [
          { label: "Jan", value: 120, display: "120" },
          { label: "Feb", value: 135, display: "135" },
          { label: "Mar", value: 210, display: "210" },
          { label: "Apr", value: 290, display: "290" },
          { label: "May", value: 340, display: "340" },
        ],
      },
    },
  },
  {
    categoryId: "flowchart-framework",
    brief: {
      themeId: "sage",
      headline: "How We Ship A Fix",
      subheadline: "Five steps, same day",
      nodes: ["Reproduce", "Write The Test", "Patch", "Review", "Release"],
      icons: ["search", "checklist", "code", "team", "launch"],
      notes: [
        "Confirm the bug on staging",
        "A failing test before any code",
        "Smallest change that passes",
        "One reviewer, under an hour",
        "Behind a flag, rolled out by noon",
      ],
      heroIcon: "process",
    },
  },
  {
    categoryId: "infographic",
    brief: {
      themeId: "teal",
      headline: "Hiring Checklist",
      subheadline: "What we check before every offer",
      nodes: ["Work Sample", "Team Fit", "References", "Growth Path", "Fair Offer"],
      icons: ["code", "team", "customer", "growth", "money"],
      notes: [
        "A paid task close to the real job",
        "Two peers they would work with",
        "Two calls, not a form",
        "Where they could be in a year",
        "Banded pay, shared up front",
      ],
      heroIcon: "hiring",
    },
  },
  {
    categoryId: "infographic",
    brief: {
      themeId: "plum",
      headline: "Stop Guessing",
      subheadline: "The takeaway: write the decision down before you build",
      nodes: [],
      cards: [],
      heroIcon: "target",
    },
    slide: { index: 3, total: 4 },
  },
  // Scripts Inter cannot draw. These go through the fallback fonts in
  // lib/og-fonts.ts: Hindi conjuncts and matras must join, emoji must come out
  // as line icons, and the rupee sign must not be a box.
  {
    categoryId: "infographic",
    brief: {
      themeId: "ember",
      headline: "टीम क्यों धीमी होती है",
      subheadline: "हर तिमाही चुपचाप खो जाने वाले तीन हफ़्ते",
      nodes: ["अस्पष्ट ज़िम्मेदारी", "छुपी निर्भरता", "समीक्षा की कतार"],
      icons: ["team", "branch", "time"],
      notes: [
        "कोई तय नहीं करता कि फ़ैसला किसका है",
        "टीमें एक-दूसरे का इंतज़ार करती हैं",
        "पूरा काम दिनों तक रिव्यू में पड़ा रहता है",
      ],
      heroIcon: "team",
      cards: ["कम हैंडऑफ़", "साफ़ मालिक"],
    },
  },
  {
    categoryId: "social-screenshot",
    brief: {
      themeId: "arctic",
      headline: "On launch day",
      subheadline: "1 hour ago",
      bodyText: "We crossed ₹10 lakh MRR today 🎉 Took 14 months ❤️, 3 pivots ✔️ and one very patient team 🙏 Next stop: ₹1 crore 🚀",
    },
  },
  {
    categoryId: "quote-card",
    brief: {
      themeId: "ink",
      headline: "काम छोटा, असर बड़ा ✅",
      subheadline: "Hinglish mein ek seekh",
      bodyText: "Har हफ़्ते ek चीज़ ship karo. Perfect plan se behtar hai ek working step.",
    },
  },
];

export default async function RenderPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();

  const results = await Promise.all(
    SAMPLES.map(async (s, i) => {
      const category = getImageCategory(s.categoryId);
      try {
        // Code only, as production is: no generated picture behind the type,
        // so this page costs nothing to open.
        const buf = await renderDesignedImage({
          category,
          brief: { ...s.brief, backgroundScene: undefined },
          seed: `preview-${i}`,
          // Each sample names the palette it is here to show, so look it up
          // rather than letting the seed assign one - otherwise the caption
          // below says "paper" over a tile that rendered indigo, and half
          // the palettes never appear on the page at all.
          theme: resolveTheme(s.brief.themeId),
          author: { name: "Jayesh Mistry", headline: "Senior QA Lead at Testriq" },
          slide: s.slide,
        });
        // Optional: set RENDER_PREVIEW_DIR to also drop the PNGs on disk, for
        // inspecting a layout at full 1080px rather than scaled into the grid.
        try {
          const dir = process.env.RENDER_PREVIEW_DIR;
          if (dir) {
            const fs = await import("node:fs");
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(`${dir}/${i}-${s.categoryId}.png`, buf);
          }
        } catch {
          /* preview convenience only */
        }
        return {
          label: `${category.label} (${category.genApproach})${s.slide ? " - carousel slide" : ""}`,
          theme: s.brief.themeId ?? "auto",
          src: `data:image/png;base64,${buf.toString("base64")}`,
          bytes: buf.length,
          error: null as string | null,
        };
      } catch (err) {
        console.error(`[render-preview] ${category.id} failed:`, err);
        return {
          label: category.label,
          theme: s.brief.themeId ?? "auto",
          src: null,
          bytes: 0,
          error: (err as Error).message,
        };
      }
    })
  );

  const failed = results.filter((r) => r.error).length;

  // The guide's five reference outputs, drawn the production way: a code spec
  // through renderVerifiedCode (renderer + verifier, nothing uploaded), a model
  // spec only as the prompt it would send - no image model call, no cost.
  const guide = await Promise.all(
    GUIDE_SAMPLES.map(async (g) => {
      // A pending sample names a style that does not exist yet, so it must not
      // go through getImageCategory(), which would quietly map it to another.
      if (g.pending) return { title: g.title, meta: `${g.categoryId} · not built yet`, note: g.pending };
      const styled = getImageCategory(g.categoryId);
      const size =
        styled.strategy === "gemini" ? "size from IMAGE_SIZE" : `${styled.canvas.width}×${styled.canvas.height}`;
      const base = {
        title: g.title,
        meta: `${styled.id} · ${styled.strategy} · template v${styled.templateVersion} · ${size}`,
      };
      const theme = resolveTheme(g.themeId);
      const styledSpec = specFromFields(styled, theme.id, g.fields);
      if (routeFor(styled) === "model") {
        return { ...base, prompt: buildModelImagePrompt(styledSpec, styled, theme) };
      }
      // AI route off (IMAGE_AI_ROUTE / no key): show what production draws
      // instead - the mapped code style - not a prompt nothing would send.
      const { spec, category } =
        styled.renderer === "model" ? toCodeFallbackSpec(styledSpec, styled) : { spec: styledSpec, category: styled };
      try {
        const res = await renderVerifiedCode(category, spec, theme, "guide-sample", {
          author: { name: "Product Engineering Notes", headline: "Engineering team" },
          deadline: Date.now() + 60_000,
        });
        if (!res.ok) return { ...base, error: `verify ${res.reason}: ${res.issues.join("; ")}` };
        return {
          ...base,
          src: `data:image/png;base64,${res.buffer.toString("base64")}`,
          verdict: `${res.engine}${res.category.id !== category.id ? ` (as ${res.category.id})` : ""} · verify ${res.verify} after ${res.attempts} attempt${res.attempts === 1 ? "" : "s"}`,
        };
      } catch (err) {
        console.error(`[render-preview] guide sample ${category.id} failed:`, err);
        return { ...base, error: (err as Error).message };
      }
    })
  );

  // Every browser style, light and dark, drawn by the browser AND by its satori
  // stand-in, from the guide sample's spec: the design change and the fallback
  // a user would get if the image-renderer service were down.
  const browserOn = browserRendererUrl();
  const author = { name: "Product Engineering Notes", headline: "Engineering team" };
  // The photo styles frame a drawn stand-in, cleaned the way a real upload is.
  const photo = await preparePhoto(await samplePhoto());
  const jobs = IMAGE_CATEGORIES.filter((c) => c.strategy === "browser").flatMap((category) => {
    const samples = [STYLE_SAMPLES[category.id], ...(category.id === "venn-matrix" ? [MATRIX_SAMPLE] : []), ...(category.id === "data-chart" ? CHART_SAMPLES : [])].filter(Boolean);
    const guideFields = GUIDE_SAMPLES.find((g) => g.categoryId === category.id)?.fields;
    // A style with several layouts shows each one once; the others, light and dark.
    return samples.length > 0
      ? samples.flatMap((sample) => sample.themes.map((themeId, variant) => ({ category, themeId, fields: { ...sample.fields, variant } })))
      : ["arctic", "midnight"].map((themeId) => ({ category, themeId, fields: guideFields ?? { headline: category.label } }));
  });
  const drawPair = async ({ category, themeId, fields }: (typeof jobs)[number]) => {
    const theme = resolveTheme(themeId);
    const spec = specFromFields(category, theme.id, fields);
    const opts = { author, deadline: Date.now() + 60_000, ...(category.userPhoto ? { photo } : {}) };
    const show = (res: Awaited<ReturnType<typeof renderVerifiedCode>>, wanted: "browser" | "satori") =>
      !res.ok
        ? { error: `verify ${res.reason}: ${res.issues.join("; ")}` }
        : res.engine !== wanted
          ? { error: `browser renderer did not draw it (${browserOn ? "service down or failed - see server log" : "IMAGE_RENDERER_URL not set"})` }
          : {
              src: `data:image/png;base64,${res.buffer.toString("base64")}`,
              verdict: `${res.engine}${res.category.id !== category.id ? ` (as ${res.category.id})` : ""} · verify ${res.verify} · ${res.attempts} attempt${res.attempts === 1 ? "" : "s"}`,
            };
    const [browser, satori] = await Promise.all([
      renderVerifiedCode(category, spec, theme, "preview-browser", opts).then((r) => show(r, "browser")),
      renderVerifiedStandIn(category, spec, theme, "preview-satori", opts).then((r) => show(r, "satori")),
    ]);
    const layout = category.variants > 1 ? ` · layout ${(spec.variant ?? 0) + 1} of ${category.variants}` : "";
    return { title: `${category.label}${layout} · ${themeId}`, browser, satori };
  };
  // One after another: the service draws one page at a time and refuses a long queue.
  const pairs: Awaited<ReturnType<typeof drawPair>>[] = [];
  for (const job of jobs) pairs.push(await drawPair(job));

  // One carousel per deck design, drawn by the browser, then the same slides in
  // satori: what a deck looks like when any slide of it fails in the browser.
  const slideCategory = getImageCategory("infographic");
  const decks: { title: string; slides: { src?: string; error?: string }[] }[] = [];
  for (let variant = 0; variant <= DECK_VARIANTS; variant++) {
    const engine = variant < DECK_VARIANTS ? "browser" : "satori";
    const theme = resolveTheme(["arctic", "ember", "midnight", "arctic"][variant] ?? "arctic");
    const slides: { src?: string; error?: string }[] = [];
    for (let index = 0; index < DECK_SAMPLE.length; index++) {
      const res = await renderVerifiedSlide(engine, slideCategory, specFromFields(slideCategory, theme.id, DECK_SAMPLE[index]), theme, "preview-deck", {
        slide: { index, total: DECK_SAMPLE.length, variant },
        deadline: Date.now() + 60_000,
      });
      slides.push(res.ok ? { src: `data:image/png;base64,${res.buffer.toString("base64")}` } : { error: res.issues.join("; ") });
    }
    decks.push({ title: `${engine === "browser" ? `Deck design ${variant + 1} of ${DECK_VARIANTS}` : "Satori backup"} · ${theme.id}`, slides });
  }

  return (
    <div style={{ padding: 24, fontFamily: "system-ui, sans-serif", background: "#111", color: "#eee" }}>
      <h2 style={{ fontSize: 16, marginBottom: 4 }}>Browser renderer vs satori stand-in</h2>
      <p style={{ fontSize: 12, color: "#aaa", marginBottom: 12 }}>
        {browserOn ? `Image-renderer service: ${browserOn}` : "IMAGE_RENDERER_URL is not set: only the satori side can draw."} Left:
        what users get. Right: what they get when the service is off or down.
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(620px, 1fr))", gap: 20, marginBottom: 32 }}>
        {pairs.map((p, i) => (
          <div key={i} style={{ border: "1px solid #333", borderRadius: 8, padding: 10 }}>
            <div style={{ fontSize: 13, marginBottom: 6 }}>{p.title}</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              {[p.browser, p.satori].map((side, j) => (
                <div key={j}>
                  {"src" in side && side.src ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={side.src} alt={p.title} style={{ width: "100%", display: "block", borderRadius: 4 }} />
                      <div style={{ fontSize: 11, marginTop: 6, color: "#4ade80" }}>{side.verdict}</div>
                    </>
                  ) : (
                    <pre style={{ color: "#f87171", fontSize: 11, whiteSpace: "pre-wrap" }}>{"error" in side ? side.error : ""}</pre>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <h2 style={{ fontSize: 16, marginBottom: 12 }}>Carousel decks</h2>
      {decks.map((d) => (
        <div key={d.title} style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 13, marginBottom: 6 }}>{d.title}</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 }}>
            {d.slides.map((s, i) =>
              s.src ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={i} src={s.src} alt={`${d.title}, slide ${i + 1}`} style={{ width: "100%", display: "block" }} />
              ) : (
                <pre key={i} style={{ color: "#f87171", fontSize: 11, whiteSpace: "pre-wrap" }}>{s.error}</pre>
              )
            )}
          </div>
        </div>
      ))}
      <h2 style={{ fontSize: 16, marginBottom: 4 }}>Guide samples</h2>
      <p style={{ fontSize: 12, color: "#aaa", marginBottom: 12 }}>
        The image-engine plan&apos;s five reference outputs. Code styles go through the real renderer and verifier; AI
        styles show the prompt they would send.
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: 20, marginBottom: 32 }}>
        {guide.map((g, i) => (
          <div key={i} style={{ border: "1px solid #333", borderRadius: 8, padding: 10 }}>
            <div style={{ fontSize: 13, marginBottom: 2 }}>{g.title}</div>
            <div style={{ fontSize: 11, marginBottom: 6, color: "#888" }}>{g.meta}</div>
            {"src" in g && g.src ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={g.src} alt={g.title} style={{ width: "100%", display: "block", borderRadius: 4 }} />
                <div style={{ fontSize: 11, marginTop: 6, color: "#4ade80" }}>{g.verdict}</div>
              </>
            ) : "prompt" in g ? (
              <pre style={{ fontSize: 11, whiteSpace: "pre-wrap", color: "#ccc", maxHeight: 360, overflow: "auto" }}>{g.prompt}</pre>
            ) : "note" in g ? (
              <p style={{ fontSize: 12, color: "#fbbf24" }}>{g.note}</p>
            ) : (
              <pre style={{ color: "#f87171", fontSize: 11, whiteSpace: "pre-wrap" }}>{"error" in g ? g.error : ""}</pre>
            )}
          </div>
        ))}
      </div>
      <h1 style={{ fontSize: 20, marginBottom: 4 }}>Render preview</h1>
      <p style={{ fontSize: 13, color: failed ? "#f87171" : "#4ade80", marginBottom: 20 }}>
        {results.length - failed}/{results.length} rendered
        {failed > 0 ? ` - ${failed} FAILED` : ""}
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: 20 }}>
        {results.map((r, i) => (
          <div key={i} style={{ border: "1px solid #333", borderRadius: 8, padding: 10 }}>
            <div style={{ fontSize: 12, marginBottom: 6, color: "#aaa" }}>
              {r.label} · theme: {r.theme} · {Math.round(r.bytes / 1024)}KB
            </div>
            {r.src ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={r.src} alt={r.label} style={{ width: "100%", display: "block", borderRadius: 4 }} />
            ) : (
              <pre style={{ color: "#f87171", fontSize: 11, whiteSpace: "pre-wrap" }}>{r.error}</pre>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
