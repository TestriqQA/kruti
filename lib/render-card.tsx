import satori, { type SatoriNode } from "satori";
import sharp from "sharp";
import type { ImageCategory } from "@/lib/image-categories";
import { assignTheme, withAlpha, type ImageTheme } from "@/lib/image-themes";
import { getRenderFonts, FONT_FAMILY } from "@/lib/og-fonts";
import { resolveIcon } from "@/lib/image-icons";

/**
 * ─── Code-rendered post images ───────────────────────────────────────────────
 *
 * Twelve of the seventeen image categories are information design: a headline, a
 * supporting line, some short labels, laid out on a structure. Those were being
 * produced by asking a diffusion model, in prose, to set a headline at "about 12
 * to 18 percent of the image height", spell every label correctly, and draw no
 * border - none of which a diffusion model can be instructed to do reliably,
 * because it is sampling pixels, not laying out type.
 *
 * That is the whole reason the images came back with misspelled labels, headlines
 * too small to read on a phone, and a different look every time. The prompt was
 * not the problem; the renderer was.
 *
 * So these formats are now laid out in code - the same brief JSON the model
 * already returns (headline, subheadline, bodyText, nodes, cards) rendered
 * through Satori via next/og. The text is real text:
 *
 *   - spelling and wrapping are exact, because nothing is being imagined;
 *   - type scale is enforced in CSS, so the headline cannot come out small;
 *   - the palette is applied from tokens, so a set looks like a set;
 *   - it costs nothing per image and takes ~200ms rather than 10-20s, which
 *     also takes the 60s function limit off the table for carousels.
 *
 * The five genuinely photographic categories (one meme, four realistic scenes)
 * still go to the image model - that IS what it is good at. See lib/imagen.ts
 * for the split.
 *
 * ── The pipeline ──
 * Satori lays the JSX out and emits an SVG, then sharp rasterises it to PNG.
 *
 * Not next/og, which wraps the same Satori but bundles its own resvg and
 * fallback font: on Windows its Node build resolves that font to a malformed
 * path (`.\file:\C:\...`) and throws ERR_INVALID_URL at module init, before any
 * font you pass it is even considered. That makes every image fail in local dev
 * on this team's machines. Driving Satori directly also means sharp - already a
 * dependency for image cropping - does the raster step, so there is no second
 * native module to ship.
 *
 * Satori converts text to SVG <path> data, so the SVG handed to sharp carries no
 * font references at all and rasterises identically everywhere.
 *
 * ── Satori constraints, for anyone editing a layout ──
 * Satori 0.64. Layouts are flexbox; grid, boxShadow and lineClamp also work
 * (lineClamp only on a `display: block` leaf). Any element with more than one
 * child needs an explicit `display: flex`. Inter has only the loaded weights
 * (400/600/800). Text inside an <svg> is not drawn. Keep to these and the
 * output is deterministic.
 */

export const IMAGE_SIZE = 1080;
const PAD = 76;

/** The brief fields a layout can use. A subset of ImageBrief. */
export interface DesignBrief {
  headline: string;
  subheadline?: string;
  bodyText?: string;
  nodes?: string[];
  cards?: string[];
  themeId?: string;
  /** One icon concept per node, same order. See lib/image-icons.ts. */
  icons?: string[];
  /** The icon representing the whole graphic. */
  heroIcon?: string;
  /** Art direction for the picture behind the graphic (hybrid mode). */
  backgroundScene?: string;
  /** One short explanation per node, same order. Infographic and flowchart cards. */
  notes?: string[];
  /** The figures for a data chart, every one taken from the post. */
  chart?: ChartSpec;
  /**
   * The two side labels of a comparison, as the post frames them ("MYTH" /
   * "FACT", "OLD WAY" / "NEW WAY"). BEFORE / AFTER when absent.
   */
  sideLabels?: [string, string];
}

/** One figure on a chart. `value` sets the scale, `display` is what is printed. */
export interface ChartPoint {
  label: string;
  value: number;
  display: string;
}

/**
 * A chart drawn to scale from the post's own numbers.
 *
 * Validated in lib/image-brief.ts (clampChart) before it gets here: a donut
 * always holds percentages of one whole, bars and lines always have two or
 * more points. The renderer can trust the shape and just draw.
 */
export interface ChartSpec {
  kind: "bar" | "line" | "donut";
  points: ChartPoint[];
  /** Context or source line, as the post states it. */
  note?: string;
}

export interface RenderOptions {
  category: ImageCategory;
  brief: DesignBrief;
  /** Stable string (the post id). The palette is assigned from it. */
  seed: string;
  /**
   * Force a specific palette instead of the one the seed assigns.
   *
   * Only /render-preview sets this. That page exists to show every palette
   * once, which it cannot do through the seed - assignTheme() spreads ten
   * fixed seeds over whatever they happen to hash to, which for preview-0..9
   * is five palettes with ink four times. Generation never passes it, so
   * real posts keep getting the assigned palette.
   */
  theme?: ImageTheme;
  /** Used only by the social-screenshot format. */
  author?: { name?: string | null; headline?: string | null };
  /** Set for carousel slides so the set gets a position indicator. */
  slide?: { index: number; total: number };
  /**
   * A TEXT-FREE picture to composite the text layer over. Omit it (or pass
   * nothing when the image model failed) and the same layouts render on a
   * solid themed field instead.
   */
  background?: Buffer;
  /**
   * photo-frame only: the user's own photo as a data: URI, already cropped to
   * SATORI_PHOTO_BOX (lib/render/photo.ts). Drawn as a picture, never as text.
   */
  photo?: string;
  /**
   * Called once per laid-out element, with its final box in frame pixels.
   *
   * This is how lib/image-verify.ts checks a render against its spec without
   * OCR: Satori already knows where every word landed and what it says, so the
   * verifier reads the layout instead of re-reading the pixels. Omit it and the
   * render is exactly what it was before - Satori skips the callback entirely.
   */
  onNode?: (node: RenderedNode) => void;
}

/**
 * One element as Satori laid it out: absolute box (left/top/width/height, in
 * frame pixels), its tag, its own props (style included, children excluded),
 * and `textContent` when its only child is a string. For a text element the box
 * is the tight bounds of the wrapped lines, not the layout box.
 */
export type RenderedNode = SatoriNode;

/**
 * The palette a render will use. Exposed so the verifier resolves exactly the
 * same theme the pixels were painted with (the page background it falls back
 * to when no ancestor paints one).
 */
export function renderThemeFor(opts: Pick<RenderOptions, "theme" | "seed">): ImageTheme {
  return opts.theme ?? assignTheme(opts.seed);
}

// ─── Type scale ──────────────────────────────────────────────────────────────
// Sized off character count rather than a fixed value: the brief asks for 34
// characters, so a short headline is genuinely large, and a longer one (up to
// HEADLINE_HARD_MAX, lib/image-brief.ts) steps down instead of being cut.

function headlineSize(text: string, compact = false): number {
  const n = text.trim().length;
  const base = n <= 16 ? 112 : n <= 24 ? 94 : n <= 34 ? 80 : 66;
  // In a split the picture already takes a third of the frame, so a headline
  // that wraps to two lines at full size pushes the chips off the bottom edge.
  return compact ? Math.min(base, 76) : base;
}

function heroSize(text: string): number {
  const n = text.trim().length;
  if (n <= 4) return 300;
  if (n <= 8) return 220;
  if (n <= 18) return 150;
  if (n <= 40) return 104;
  if (n <= 90) return 72;
  return 54;
}

function nodeSize(count: number): number {
  if (count <= 2) return 44;
  if (count === 3) return 40;
  if (count === 4) return 36;
  return 32;
}

// ─── Shared pieces ───────────────────────────────────────────────────────────

/** The short accent bar that anchors the top-left of most layouts. */
function AccentRule({ t }: { t: ImageTheme }) {
  return (
    <div
      style={{
        display: "flex",
        width: 96,
        height: 10,
        borderRadius: 999,
        backgroundColor: t.accent,
      }}
    />
  );
}

/**
 * Soft depth under a card, so a panel lifts off the page instead of sitting on
 * it as a flat outline. Tinted with the theme's own text colour, never grey,
 * so a warm palette gets a warm shadow. Dark palettes get a plain deep shadow:
 * a tinted one on a near-black field is invisible.
 */
function elevation(t: ImageTheme, strength: 1 | 2 = 1): { boxShadow: string } {
  if (t.mode === "dark") {
    return { boxShadow: `0 ${10 * strength}px ${26 * strength}px rgba(0,0,0,${0.28 + 0.1 * strength})` };
  }
  return {
    boxShadow: `0 ${8 * strength}px ${24 * strength}px ${withAlpha(t.text, 0.07 * strength)}, 0 2px 5px ${withAlpha(t.text, 0.05)}`,
  };
}

/** Cut to whole words, for fields the brief does not clamp (author headline). */
function cutWords(s: string, max: number): string {
  const v = s.replace(/\s+/g, " ").trim();
  if (v.length <= max) return v;
  const cut = v.slice(0, max);
  const sp = cut.lastIndexOf(" ");
  return (sp > 0 ? cut.slice(0, sp) : cut).replace(/[,;:|\-]+$/, "").trim();
}

function Headline({ text, t, align = "left", compact = false }: { text: string; t: ImageTheme; align?: "left" | "center"; compact?: boolean }) {
  return (
    <div
      style={{
        display: "flex",
        fontSize: headlineSize(text, compact),
        fontWeight: 800,
        lineHeight: 1.04,
        letterSpacing: -2,
        color: t.text,
        textAlign: align,
        ...(align === "center" ? { justifyContent: "center" } : {}),
      }}
    >
      {text}
    </div>
  );
}

function Subhead({ text, t, align = "left" }: { text: string; t: ImageTheme; align?: "left" | "center" }) {
  if (!text) return null;
  return (
    <div
      style={{
        display: "flex",
        fontSize: 34,
        fontWeight: 400,
        lineHeight: 1.35,
        color: t.textMuted,
        textAlign: align,
        ...(align === "center" ? { justifyContent: "center" } : {}),
      }}
    >
      {text}
    </div>
  );
}

/** Bottom chip row for the optional `cards` labels. */
function CardChips({ cards, t }: { cards: string[]; t: ImageTheme }) {
  if (cards.length === 0) return null;
  return (
    // marginTop + flexShrink 0: a full grid above must never sit flush on the chips.
    <div style={{ display: "flex", flexDirection: "row", flexWrap: "wrap", gap: 14, marginTop: 22, flexShrink: 0 }}>
      {cards.map((c) => (
        <div
          key={c}
          style={{
            display: "flex",
            paddingTop: 14,
            paddingBottom: 14,
            paddingLeft: 26,
            paddingRight: 26,
            borderRadius: 999,
            backgroundColor: t.surface,
            border: `2px solid ${t.border}`,
            color: t.text,
            fontSize: 27,
            fontWeight: 600,
          }}
        >
          {c}
        </div>
      ))}
    </div>
  );
}

/** Carousel position dots, so a set visibly reads as one set. */
function SlideDots({ slide, t }: { slide: { index: number; total: number }; t: ImageTheme }) {
  return (
    <div style={{ display: "flex", flexDirection: "row", gap: 12, alignItems: "center" }}>
      {Array.from({ length: slide.total }).map((_, i) => (
        <div
          key={i}
          style={{
            display: "flex",
            width: i === slide.index ? 44 : 14,
            height: 14,
            borderRadius: 999,
            backgroundColor: i === slide.index ? t.accent : t.border,
          }}
        />
      ))}
    </div>
  );
}

function Tick({ t }: { t: ImageTheme }) {
  return (
    <svg width="34" height="34" viewBox="0 0 24 24" fill="none">
      <path
        d="M20 6 9 17l-5-5"
        stroke={t.onAccent}
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** A rounded tile carrying one icon, in the accent colour. */
function IconTile({
  concept,
  seed,
  t,
  size = 60,
  radius = 18,
}: {
  concept?: string;
  seed?: string;
  t: ImageTheme;
  size?: number;
  radius?: number;
}) {
  const Icon = resolveIcon(concept, seed);
  return (
    <div
      style={{
        display: "flex",
        width: size,
        height: size,
        borderRadius: radius,
        backgroundColor: t.accent,
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      <Icon size={Math.round(size * 0.56)} color={t.onAccent} strokeWidth={2.4} />
    </div>
  );
}

/**
 * The large icon that anchors a slide with no list to show.
 *
 * This is what keeps a hook, takeaway or announcement from being a headline
 * floating in an empty frame - the first version of these layouts had exactly
 * that problem, and it read as broken rather than minimal.
 */
function HeroIcon({ concept, seed, t, size = 150 }: { concept?: string; seed?: string; t: ImageTheme; size?: number }) {
  const Icon = resolveIcon(concept, seed);
  return (
    <div
      style={{
        display: "flex",
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.28),
        backgroundColor: t.accent,
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      <Icon size={Math.round(size * 0.52)} color={t.onAccent} strokeWidth={2.2} />
    </div>
  );
}

/**
 * The middle region of a layout.
 *
 * flexGrow + centred, never `justifyContent: space-between` on the frame. The
 * earlier version spaced the header and the list to opposite edges, so a slide
 * with three short rows left a huge dead band through the middle of the image.
 */
function Body({ children, gap = 18 }: { children: React.ReactNode; gap?: number }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        flexGrow: 1,
        justifyContent: "center",
        gap,
      }}
    >
      {children}
    </div>
  );
}

function Header({ brief, t, compact = false }: { brief: DesignBrief; t: ImageTheme; compact?: boolean }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: compact ? 16 : 22, flexShrink: 0 }}>
      <AccentRule t={t} />
      <Headline text={brief.headline} t={t} compact={compact} />
      <Subhead text={brief.subheadline ?? ""} t={t} />
    </div>
  );
}

/** Shared by every layout with nothing to list: one big icon carries the frame. */
function Statement({ brief, t, align = "left" }: { brief: DesignBrief; t: ImageTheme; align?: "left" | "center" }) {
  const centre = align === "center";
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        flexGrow: 1,
        justifyContent: "center",
        alignItems: centre ? "center" : "flex-start",
        gap: 46,
      }}
    >
      <HeroIcon concept={brief.heroIcon} seed={brief.headline} t={t} size={160} />
      <div style={{ display: "flex", flexDirection: "column", gap: 22, alignItems: centre ? "center" : "flex-start" }}>
        <Headline text={brief.headline} t={t} align={align} />
        <Subhead text={brief.subheadline ?? ""} t={t} align={align} />
      </div>
    </div>
  );
}

// ─── Layouts ─────────────────────────────────────────────────────────────────

/** Width of the content box every layout is laid out in. */
const CONTENT_W = IMAGE_SIZE - PAD * 2;

/** Headline on the left, the post's hero icon on the right. */
function IconHeader({ brief, t }: { brief: DesignBrief; t: ImageTheme }) {
  return (
    <div style={{ display: "flex", flexDirection: "row", alignItems: "flex-start", gap: 28, flexShrink: 0 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 18, flexGrow: 1, flexShrink: 1 }}>
        <AccentRule t={t} />
        <Headline text={brief.headline} t={t} compact />
        <Subhead text={brief.subheadline ?? ""} t={t} />
      </div>
      <HeroIcon concept={brief.heroIcon} seed={brief.headline} t={t} size={112} />
    </div>
  );
}

/**
 * One section of the infographic grid: number, icon, title and a line of
 * explanation. The explanation is what makes it teach rather than list - the
 * earlier layout was a column of bare labels, which read as a table of contents.
 */
function InfoCard({
  label,
  note,
  icon,
  index,
  t,
  outer,
  dense,
  wide,
}: {
  label: string;
  note?: string;
  icon?: string;
  index: number;
  t: ImageTheme;
  /** Outer width in px; padding and border come out of it (satori is content-box). */
  outer: number;
  dense: boolean;
  /** A lone last card spanning the row, laid out horizontally. */
  wide?: boolean;
}) {
  const pad = wide ? 24 : dense ? 20 : 26;
  const border = 2;
  const number = String(index + 1).padStart(2, "0");
  const title = (
    <div style={{ display: "flex", fontSize: wide ? 34 : dense ? 31 : 33, fontWeight: 800, color: t.text, lineHeight: 1.15 }}>
      {label}
    </div>
  );
  // Block + lineClamp: a note the model overwrote still ends in an ellipsis on
  // its second line instead of pushing the grid into the chips below.
  const body = note ? (
    <div style={{ display: "block", fontSize: wide ? 24 : 23, fontWeight: 400, color: t.textMuted, lineHeight: 1.32, lineClamp: 2 }}>
      {note}
    </div>
  ) : null;

  return (
    <div
      style={{
        display: "flex",
        flexDirection: wide ? "row" : "column",
        alignItems: wide ? "center" : "stretch",
        gap: wide ? 24 : dense ? 10 : 14,
        width: outer - pad * 2 - border * 2,
        flexShrink: 0,
        backgroundColor: t.surface,
        border: `${border}px solid ${t.border}`,
        borderRadius: 24,
        padding: pad,
        ...elevation(t),
      }}
    >
      {wide ? (
        <IconTile concept={icon} seed={label} t={t} size={68} radius={20} />
      ) : (
        <div style={{ display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
          <IconTile concept={icon} seed={label} t={t} size={dense ? 54 : 60} />
          <div style={{ display: "flex", fontSize: dense ? 36 : 40, fontWeight: 800, color: withAlpha(t.accent, 0.45) }}>
            {number}
          </div>
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 6, flexGrow: 1, flexShrink: 1 }}>
        {title}
        {body}
      </div>
      {wide && (
        <div style={{ display: "flex", fontSize: 44, fontWeight: 800, color: withAlpha(t.accent, 0.45), flexShrink: 0 }}>
          {number}
        </div>
      )}
    </div>
  );
}

/**
 * Split n items into grid rows. Up to three stack as full-width rows (big type,
 * no dead band under a short grid); four and five go two to a row.
 */
function gridRows<T>(items: T[]): T[][] {
  const cols = items.length <= 3 ? 1 : 2;
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += cols) rows.push(items.slice(i, i + cols));
  return rows;
}

/** designed-infographic, and the fallback for anything unmapped. */
function Infographic({ brief, t, compact }: { brief: DesignBrief; t: ImageTheme; compact?: boolean }) {
  const nodes = brief.nodes ?? [];
  const icons = brief.icons ?? [];
  const notes = brief.notes ?? [];
  if (nodes.length === 0) return <Statement brief={brief} t={t} />;
  // A hybrid split (no longer produced) keeps the old list, which fits a short band.
  if (compact) return <InfoList brief={brief} t={t} compact />;

  const gap = 20;
  const dense = nodes.length >= 4;
  const items = nodes.map((label, i) => ({ label, note: notes[i], icon: icons[i], index: i }));
  const rows = gridRows(items);

  return (
    <>
      <IconHeader brief={brief} t={t} />
      <div style={{ display: "flex", height: 26, flexShrink: 0 }} />
      <Body gap={gap}>
        {rows.map((row, r) => {
          const lone = row.length === 1;
          const outer = lone ? CONTENT_W : Math.floor((CONTENT_W - gap * (row.length - 1)) / row.length);
          return (
            <div key={r} style={{ display: "flex", flexDirection: "row", gap, alignItems: "stretch" }}>
              {row.map((it) => (
                <InfoCard key={it.label} {...it} t={t} outer={outer} dense={dense} wide={lone} />
              ))}
            </div>
          );
        })}
      </Body>
      <CardChips cards={brief.cards ?? []} t={t} />
    </>
  );
}

// ─── Flowchart ───────────────────────────────────────────────────────────────

/** A real arrow: shaft plus head, in the accent colour. */
function Arrow({ dir, t, length }: { dir: "right" | "left" | "down"; t: ImageTheme; length: number }) {
  const thick = 34;
  const head = 18;
  if (dir === "down") {
    const c = thick / 2;
    return (
      <svg width={thick} height={length} viewBox={`0 0 ${thick} ${length}`}>
        <path d={`M${c} 2 L${c} ${length - head}`} stroke={t.accent} strokeWidth="5" strokeLinecap="round" />
        <path d={`M${c - 13} ${length - head - 2} L${c} ${length - 2} L${c + 13} ${length - head - 2} Z`} fill={t.accent} />
      </svg>
    );
  }
  const c = thick / 2;
  const shaft =
    dir === "right" ? `M2 ${c} L${length - head} ${c}` : `M${length - 2} ${c} L${head} ${c}`;
  const tip =
    dir === "right"
      ? `M${length - head - 2} ${c - 13} L${length - 2} ${c} L${length - head - 2} ${c + 13} Z`
      : `M${head + 2} ${c - 13} L2 ${c} L${head + 2} ${c + 13} Z`;
  return (
    <svg width={length} height={thick} viewBox={`0 0 ${length} ${thick}`}>
      <path d={shaft} stroke={t.accent} strokeWidth="5" strokeLinecap="round" />
      <path d={tip} fill={t.accent} />
    </svg>
  );
}

/** One step box. The first is marked START, the last is filled as the RESULT. */
function FlowBox({
  label,
  note,
  icon,
  index,
  role,
  t,
  outer,
  dense,
}: {
  label: string;
  note?: string;
  icon?: string;
  index: number;
  role: "start" | "step" | "end";
  t: ImageTheme;
  outer: number;
  dense: boolean;
}) {
  const end = role === "end";
  const pad = dense ? 18 : 22;
  const border = 3;
  const fg = end ? t.onAccent : t.text;
  const muted = end ? withAlpha(t.onAccent, 0.82) : t.textMuted;
  const tag = role === "start" ? "START" : end ? "RESULT" : `STEP ${index + 1}`;
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: dense ? 8 : 10,
        width: outer - pad * 2 - border * 2,
        flexShrink: 0,
        backgroundColor: end ? t.accent : t.surface,
        border: `${border}px solid ${role === "step" ? t.border : t.accent}`,
        borderRadius: 22,
        padding: pad,
        ...elevation(t),
      }}
    >
      <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 12 }}>
        <div
          style={{
            display: "flex",
            width: 44,
            height: 44,
            borderRadius: 999,
            backgroundColor: end ? t.onAccent : t.accent,
            color: end ? t.accent : t.onAccent,
            fontSize: 22,
            fontWeight: 800,
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}
        >
          {index + 1}
        </div>
        <div style={{ display: "flex", fontSize: 17, fontWeight: 800, letterSpacing: 2, color: muted }}>{tag}</div>
        <div style={{ display: "flex", flexGrow: 1 }} />
        {(() => {
          const Icon = resolveIcon(icon, label);
          return <Icon size={dense ? 34 : 40} color={end ? t.onAccent : t.accent} strokeWidth={2.3} />;
        })()}
      </div>
      <div style={{ display: "flex", fontSize: dense ? 28 : 31, fontWeight: 800, color: fg, lineHeight: 1.15 }}>{label}</div>
      {note && (
        // Full onAccent on the filled RESULT box, not `muted`: 82% onAccent on
        // the accent fell under 4.5:1 on 11 of the 20 palettes, so the code
        // verifier rejected every flowchart whose last step carried a note.
        // The faded tone stays on the decorative tag above, which is not text
        // the reader needs.
        <div style={{ display: "flex", fontSize: dense ? 20 : 22, color: end ? t.onAccent : t.textMuted, lineHeight: 1.3 }}>{note}</div>
      )}
    </div>
  );
}

/**
 * flowchart-framework - boxes joined by real arrows, START to RESULT.
 *
 * Up to three steps run in one row. Four and five snake: left to right, down,
 * right to left, down - the standard way to fit a process into a square without
 * shrinking the boxes to unreadable strips. The fifth step spans the bottom row
 * as the result.
 */
function Flowchart({ brief, t }: { brief: DesignBrief; t: ImageTheme }) {
  const nodes = (brief.nodes ?? []).slice(0, 5);
  const icons = brief.icons ?? [];
  const notes = brief.notes ?? [];
  if (nodes.length === 0) return <Statement brief={brief} t={t} />;
  if (nodes.length === 1) return <Infographic brief={brief} t={t} />;

  const n = nodes.length;
  const dense = n >= 5;
  const arrowLen = 52;
  const box = (i: number, outer: number) => (
    <FlowBox
      key={i}
      label={nodes[i]}
      note={notes[i]}
      icon={icons[i]}
      index={i}
      role={i === 0 ? "start" : i === n - 1 ? "end" : "step"}
      t={t}
      outer={outer}
      dense={dense}
    />
  );
  // stretch, so every box in a row is as tall as the tallest; the arrows centre
  // themselves in their own wrapper.
  const row = (children: React.ReactNode) => (
    <div style={{ display: "flex", flexDirection: "row", alignItems: "stretch" }}>{children}</div>
  );
  const across = (dir: "right" | "left") => (
    <div style={{ display: "flex", alignItems: "center", flexShrink: 0 }}>
      <Arrow dir={dir} t={t} length={arrowLen} />
    </div>
  );

  let chart: React.ReactNode;
  if (n <= 3) {
    const outer = Math.floor((CONTENT_W - arrowLen * (n - 1)) / n);
    chart = row(
      nodes.map((_, i) => (
        <div key={i} style={{ display: "flex", flexDirection: "row", alignItems: "stretch" }}>
          {i > 0 && across("right")}
          {box(i, outer)}
        </div>
      ))
    );
  } else {
    const outer = Math.floor((CONTENT_W - arrowLen) / 2);
    const down = (side: "left" | "right") => (
      <div
        style={{
          display: "flex",
          flexDirection: "row",
          justifyContent: side === "right" ? "flex-end" : "flex-start",
        }}
      >
        <div style={{ display: "flex", width: outer, justifyContent: "center" }}>
          <Arrow dir="down" t={t} length={40} />
        </div>
      </div>
    );
    chart = (
      <div style={{ display: "flex", flexDirection: "column" }}>
        {row(
          <>
            {box(0, outer)}
            {across("right")}
            {box(1, outer)}
          </>
        )}
        {down("right")}
        {row(
          <>
            {box(3, outer)}
            {across("left")}
            {box(2, outer)}
          </>
        )}
        {n === 5 && down("left")}
        {n === 5 && <div style={{ display: "flex", flexDirection: "row" }}>{box(4, CONTENT_W)}</div>}
      </div>
    );
  }

  return (
    <>
      <IconHeader brief={brief} t={t} />
      <Body gap={0}>{chart}</Body>
      <CardChips cards={brief.cards ?? []} t={t} />
    </>
  );
}

// ─── Data charts ─────────────────────────────────────────────────────────────
//
// Text in an <svg> is not rendered by satori, so every chart is drawn in two
// layers: the shapes in SVG, the numbers and labels as positioned divs over a
// box of known size. Scale always starts at zero - a truncated axis is how a
// 3% difference gets drawn as a cliff.

const PLOT_H = 400;
/** Room above the tallest bar or point for its value label. */
const LABEL_ROOM = 62;

function AxisLabels({ points, t, colW }: { points: ChartPoint[]; t: ImageTheme; colW: number }) {
  const size = points.length >= 5 ? 20 : 24;
  return (
    <div style={{ display: "flex", flexDirection: "row", marginTop: 14 }}>
      {points.map((p) => (
        <div
          key={p.label}
          style={{
            display: "flex",
            width: colW,
            justifyContent: "center",
            textAlign: "center",
            fontSize: size,
            fontWeight: 600,
            color: t.textMuted,
            lineHeight: 1.2,
          }}
        >
          {p.label}
        </div>
      ))}
    </div>
  );
}

function Gridlines({ t, height }: { t: ImageTheme; height: number }) {
  const plot = height - LABEL_ROOM;
  return (
    <>
      {[0, 1, 2, 3].map((k) => (
        <div
          key={k}
          style={{
            position: "absolute",
            left: 0,
            top: LABEL_ROOM + (plot * k) / 4,
            width: CONTENT_W,
            height: 2,
            display: "flex",
            backgroundColor: withAlpha(t.text, 0.08),
          }}
        />
      ))}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: height - 4,
          width: CONTENT_W,
          height: 4,
          display: "flex",
          backgroundColor: withAlpha(t.text, 0.35),
        }}
      />
    </>
  );
}

function BarChart({ points, t }: { points: ChartPoint[]; t: ImageTheme }) {
  const max = Math.max(...points.map((p) => p.value));
  const colW = Math.floor(CONTENT_W / points.length);
  const barW = Math.min(150, Math.round(colW * 0.6));
  const plot = PLOT_H - LABEL_ROOM;
  const valueSize = points.length >= 5 ? 28 : 36;
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", position: "relative", width: CONTENT_W, height: PLOT_H }}>
        <Gridlines t={t} height={PLOT_H} />
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: CONTENT_W,
            height: PLOT_H - 4,
            display: "flex",
            flexDirection: "row",
            alignItems: "flex-end",
          }}
        >
          {points.map((p) => {
            const h = Math.max(10, Math.round((p.value / max) * plot));
            const top = p.value === max;
            return (
              <div
                key={p.label}
                style={{ display: "flex", flexDirection: "column", alignItems: "center", width: colW, gap: 10 }}
              >
                <div style={{ display: "flex", fontSize: valueSize, fontWeight: 800, color: top ? t.accent : t.text }}>
                  {p.display}
                </div>
                <div
                  style={{
                    display: "flex",
                    width: barW,
                    height: h,
                    backgroundColor: top ? t.accent : withAlpha(t.accent, 0.38),
                    borderTopLeftRadius: 14,
                    borderTopRightRadius: 14,
                  }}
                />
              </div>
            );
          })}
        </div>
      </div>
      <AxisLabels points={points} t={t} colW={colW} />
    </div>
  );
}

function LineChart({ points, t }: { points: ChartPoint[]; t: ImageTheme }) {
  const max = Math.max(...points.map((p) => p.value));
  const colW = CONTENT_W / points.length;
  const plot = PLOT_H - LABEL_ROOM - 4;
  const xy = points.map((p, i) => ({
    x: Math.round(colW * (i + 0.5)),
    y: Math.round(LABEL_ROOM + plot - (p.value / max) * plot),
  }));
  const base = PLOT_H - 4;
  const line = xy.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" ");
  const area = `${line} L${xy[xy.length - 1].x} ${base} L${xy[0].x} ${base} Z`;
  const valueSize = points.length >= 5 ? 26 : 32;
  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", position: "relative", width: CONTENT_W, height: PLOT_H }}>
        <Gridlines t={t} height={PLOT_H} />
        <svg
          width={CONTENT_W}
          height={PLOT_H}
          viewBox={`0 0 ${CONTENT_W} ${PLOT_H}`}
          style={{ position: "absolute", left: 0, top: 0 }}
        >
          <path d={area} fill={t.accent} fillOpacity="0.16" />
          <path d={line} fill="none" stroke={t.accent} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
          {xy.map((p, i) => {
            const last = i === xy.length - 1;
            return (
              <circle
                key={i}
                cx={p.x}
                cy={p.y}
                r={last ? 15 : 11}
                fill={last ? t.accent : t.bg}
                stroke={t.accent}
                strokeWidth="6"
              />
            );
          })}
        </svg>
        {xy.map((p, i) => (
          <div
            key={i}
            style={{
              position: "absolute",
              left: p.x - 90,
              top: p.y - 58,
              width: 180,
              display: "flex",
              justifyContent: "center",
              fontSize: valueSize,
              fontWeight: 800,
              color: i === xy.length - 1 ? t.accent : t.text,
            }}
          >
            {points[i].display}
          </div>
        ))}
      </div>
      <AxisLabels points={points} t={t} colW={Math.floor(colW)} />
    </div>
  );
}

/** Opacity steps that keep donut segments in the one accent. */
const SEGMENT_ALPHA = [1, 0.62, 0.38, 0.22];

function DonutChart({ points, t }: { points: ChartPoint[]; t: ImageTheme }) {
  const size = 420;
  const stroke = 64;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const segs = points.slice(0, 4).map((p, i) => {
    const len = (p.value / 100) * c;
    const seg = { len, offset, alpha: SEGMENT_ALPHA[i] };
    offset += len;
    return seg;
  });
  const lead = points[0];
  return (
    <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 52 }}>
      <div style={{ display: "flex", position: "relative", width: size, height: size, flexShrink: 0 }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={t.border} strokeWidth={stroke} />
          {segs.map((s, i) => (
            <circle
              key={i}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={t.accent}
              strokeOpacity={s.alpha}
              strokeWidth={stroke}
              strokeDasharray={`${s.len} ${c - s.len}`}
              strokeDashoffset={-s.offset}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          ))}
        </svg>
        <div
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            width: size,
            height: size,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <div style={{ display: "flex", fontSize: lead.display.length <= 4 ? 96 : 72, fontWeight: 800, color: t.text, letterSpacing: -3 }}>
            {lead.display}
          </div>
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 26, flexGrow: 1, flexShrink: 1 }}>
        {points.slice(0, 4).map((p, i) => (
          <div key={p.label} style={{ display: "flex", flexDirection: "row", alignItems: "flex-start", gap: 16 }}>
            <div
              style={{
                display: "flex",
                width: 26,
                height: 26,
                marginTop: 6,
                borderRadius: 8,
                backgroundColor: withAlpha(t.accent, SEGMENT_ALPHA[i]),
                flexShrink: 0,
              }}
            />
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <div style={{ display: "flex", fontSize: 40, fontWeight: 800, color: t.text }}>{p.display}</div>
              <div style={{ display: "flex", fontSize: 25, fontWeight: 600, color: t.textMuted, lineHeight: 1.2 }}>{p.label}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** data-chart - a real chart from the post's numbers, or the big stat when it has just one. */
function DataChart({ brief, t }: { brief: DesignBrief; t: ImageTheme }) {
  const chart = brief.chart;
  if (!chart || chart.points.length === 0) return <StatHero brief={brief} t={t} />;
  const Chart = chart.kind === "line" ? LineChart : chart.kind === "donut" ? DonutChart : BarChart;
  return (
    <>
      <IconHeader brief={brief} t={t} />
      <Body gap={0}>
        <Chart points={chart.points} t={t} />
      </Body>
      {chart.note && (
        <div style={{ display: "flex", fontSize: 22, fontWeight: 400, color: t.textMuted, flexShrink: 0 }}>
          {chart.note}
        </div>
      )}
    </>
  );
}

/** The original single-column list, still used inside a hybrid split. */
function InfoList({ brief, t, compact }: { brief: DesignBrief; t: ImageTheme; compact?: boolean }) {
  const nodes = brief.nodes ?? [];
  const icons = brief.icons ?? [];
  const size = nodeSize(nodes.length);
  const tile = nodes.length >= 5 ? 56 : 64;
  return (
    <>
      <Header brief={brief} t={t} compact={compact} />
      <Body gap={nodes.length >= 5 ? 14 : 20}>
        {nodes.map((n, i) => (
          <div
            key={n}
            style={{
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              gap: 24,
              backgroundColor: t.surface,
              border: `2px solid ${t.border}`,
              borderRadius: 24,
              paddingTop: 20,
              paddingBottom: 20,
              paddingLeft: 22,
              paddingRight: 30,
            }}
          >
            <IconTile concept={icons[i]} seed={n} t={t} size={tile} />
            <div style={{ display: "flex", fontSize: size, fontWeight: 600, color: t.text }}>{n}</div>
          </div>
        ))}
      </Body>
      <CardChips cards={brief.cards ?? []} t={t} />
    </>
  );
}

/** flowchart-framework, mind-map, handwritten-sketch - steps on one connected spine. */
function Diagram({ brief, t, compact }: { brief: DesignBrief; t: ImageTheme; compact?: boolean }) {
  const nodes = brief.nodes ?? [];
  const icons = brief.icons ?? [];
  if (nodes.length === 0) return <Statement brief={brief} t={t} />;
  const size = nodeSize(nodes.length);

  return (
    <>
      <Header brief={brief} t={t} compact={compact} />
      <Body gap={0}>
        <div style={{ display: "flex", flexDirection: "column" }}>
          {nodes.map((n, i) => {
            const last = i === nodes.length - 1;
            return (
              <div key={n} style={{ display: "flex", flexDirection: "row", alignItems: "stretch" }}>
                {/* The spine: step marker, then a connector stretching to the next row. */}
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 84 }}>
                  <div
                    style={{
                      display: "flex",
                      width: 66,
                      height: 66,
                      borderRadius: 999,
                      backgroundColor: t.accent,
                      color: t.onAccent,
                      fontSize: 32,
                      fontWeight: 800,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {i + 1}
                  </div>
                  {!last && <div style={{ display: "flex", width: 5, flexGrow: 1, backgroundColor: t.border }} />}
                </div>

                <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, paddingBottom: last ? 0 : 24 }}>
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 20,
                      backgroundColor: t.surface,
                      border: `2px solid ${t.border}`,
                      borderRadius: 22,
                      paddingTop: 18,
                      paddingBottom: 18,
                      paddingLeft: 24,
                      paddingRight: 28,
                      ...elevation(t),
                    }}
                  >
                    <IconComposed concept={icons[i]} seed={n} t={t} />
                    <div style={{ display: "flex", fontSize: size, fontWeight: 600, color: t.text }}>{n}</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </Body>
      <CardChips cards={brief.cards ?? []} t={t} />
    </>
  );
}

// ─── Mind map ────────────────────────────────────────────────────────────────

const BRANCH_W = 320;
const BRANCH_H = 112;

/**
 * Where each branch card sits, as card centres in the map box, for 2 to 5
 * branches. Hand-placed rather than computed on a circle: a square frame with
 * wide cards has room in the corners and the top/bottom centre, not on an even
 * ring, and a ring of five put two cards over the hub. Odd counts open at the
 * top centre so the map reads clockwise from twelve o'clock.
 */
function branchSlots(n: number, h: number): Array<[number, number]> {
  const L = BRANCH_W / 2;
  const R = CONTENT_W - BRANCH_W / 2;
  const C = CONTENT_W / 2;
  const T = BRANCH_H / 2;
  const B = h - BRANCH_H / 2;
  const M = h / 2;
  switch (n) {
    case 2:
      return [[L, M], [R, M]];
    case 3:
      return [[C, T], [R, B], [L, B]];
    case 4:
      return [[L, T], [R, T], [R, B], [L, B]];
    default:
      // A pentagon: the upper side cards drop well below the top one, so the
      // three upper cards read as a fan rather than a ragged row.
      return [[C, T], [R, T + 0.36 * (B - T)], [R, B], [L, B], [L, T + 0.36 * (B - T)]];
  }
}

/**
 * Height left for the map once the header and chips have taken theirs.
 *
 * The map is absolutely positioned, so unlike every flex layout it cannot
 * shrink to fit: a two-line headline plus a subheadline plus a chip row pushed
 * a fixed 520px map flush against the subheadline and the chips off the frame.
 * The header is estimated from the same type scale Headline uses (Inter at
 * ~0.55em average advance), with a margin, and the map takes what is left.
 */
/**
 * Height of the CardChips block, wrap included. Four 22-character chips do not
 * fit one 928px row, and budgeting one row ran the second into the margin.
 * Widths mirror CardChips: 27px text, 26px side padding, 2px border, 14px gap.
 */
function chipRowsHeight(cards: string[]): number {
  if (cards.length === 0) return 0;
  let rows = 1;
  let x = 0;
  for (const c of cards) {
    const w = c.length * 27 * 0.6 + 26 * 2 + 4;
    if (x > 0 && x + 14 + w > CONTENT_W) {
      rows++;
      x = w;
    } else {
      x += (x > 0 ? 14 : 0) + w;
    }
  }
  return 22 + rows * 64 + (rows - 1) * 14;
}

function mindMapHeight(brief: DesignBrief): number {
  // 0.6em: Inter 800 runs wider than its 0.55em average, and an estimate
  // that is short by one line pushes the chips off the frame.
  const lines = (text: string, size: number) =>
    Math.max(1, Math.ceil((text.trim().length * size * 0.6) / CONTENT_W));
  const hs = headlineSize(brief.headline);
  let header = 10 + 22 + lines(brief.headline, hs) * hs * 1.04;
  const sub = (brief.subheadline ?? "").trim();
  if (sub) header += 22 + lines(sub, 34) * 34 * 1.35;
  const chips = chipRowsHeight(brief.cards ?? []);
  const gap = 40;
  const room = IMAGE_SIZE - PAD * 2 - header - chips - gap;
  return Math.round(Math.max(400, Math.min(560, room)));
}

/**
 * mind-map - one central idea with branches radiating out.
 *
 * This used to fall through to Diagram, a numbered vertical list: the exact
 * opposite of the style's own guidance ("the branching itself is the message,
 * not a sequence"). Now the post's hero icon is the hub, every node is a branch
 * card around it, and curved connectors run from the hub to each card. The
 * connectors are drawn first, in one SVG under the cards, so each line simply
 * disappears behind its card rather than needing to be trimmed to the edge.
 */
function MindMap({ brief, t }: { brief: DesignBrief; t: ImageTheme }) {
  const nodes = (brief.nodes ?? []).slice(0, 5);
  const icons = brief.icons ?? [];
  // One branch is not a map; the list layout says it better.
  if (nodes.length < 2) return <Diagram brief={brief} t={t} />;

  const mapH = mindMapHeight(brief);
  const slots = branchSlots(nodes.length, mapH);
  const cx = CONTENT_W / 2;
  const cy = mapH / 2;
  // The hub shrinks with a short map so its halo never touches the top card.
  const HUB = Math.min(176, Math.round(mapH * 0.34));

  return (
    <>
      <Header brief={brief} t={t} />
      <div style={{ display: "flex", height: 24, flexShrink: 0 }} />
      <Body gap={0}>
        <div style={{ display: "flex", position: "relative", width: CONTENT_W, height: mapH, flexShrink: 0 }}>
          <svg
            width={CONTENT_W}
            height={mapH}
            viewBox={`0 0 ${CONTENT_W} ${mapH}`}
            style={{ position: "absolute", top: 0, left: 0 }}
          >
            {slots.map(([x, y], i) => {
              // A gentle S-curve: leave the hub horizontally, arrive vertically.
              // Straight spokes read as a wiring diagram; this reads as growth.
              const mx = (cx + x) / 2;
              return (
                <path
                  key={i}
                  d={`M ${cx} ${cy} C ${mx} ${cy}, ${mx} ${y}, ${x} ${y}`}
                  stroke={withAlpha(t.accent, 0.55)}
                  strokeWidth={5}
                  strokeLinecap="round"
                  fill="none"
                />
              );
            })}
          </svg>

          {/* Hub: a soft halo ring, then the solid accent disc with the post's icon. */}
          <div
            style={{
              display: "flex",
              position: "absolute",
              left: cx - HUB / 2 - 18,
              top: cy - HUB / 2 - 18,
              width: HUB + 36,
              height: HUB + 36,
              borderRadius: 999,
              backgroundColor: withAlpha(t.accent, 0.16),
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <div
              style={{
                display: "flex",
                width: HUB,
                height: HUB,
                borderRadius: 999,
                backgroundColor: t.accent,
                alignItems: "center",
                justifyContent: "center",
                ...elevation(t, 2),
              }}
            >
              {(() => {
                const Icon = resolveIcon(brief.heroIcon, brief.headline);
                return <Icon size={Math.round(HUB * 0.46)} color={t.onAccent} strokeWidth={2.2} />;
              })()}
            </div>
          </div>

          {nodes.map((n, i) => {
            const [x, y] = slots[i];
            const pad = 18;
            const border = 2;
            return (
              <div
                key={n}
                style={{
                  display: "flex",
                  position: "absolute",
                  left: x - BRANCH_W / 2,
                  top: y - BRANCH_H / 2,
                  // content-box: the outer box is exactly BRANCH_W x BRANCH_H.
                  width: BRANCH_W - pad * 2 - border * 2,
                  height: BRANCH_H - pad * 2 - border * 2,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 16,
                  padding: pad,
                  backgroundColor: t.surface,
                  border: `${border}px solid ${t.border}`,
                  borderRadius: 24,
                  ...elevation(t),
                }}
              >
                <IconTile concept={icons[i]} seed={n} t={t} size={56} radius={16} />
                <div
                  style={{
                    display: "block",
                    flexShrink: 1,
                    // Stepped so a 28-character label (the brief's cap) fits in
                    // two lines of the ~208px label column without an ellipsis.
                    fontSize: n.length > 20 ? 23 : n.length > 14 ? 25 : 28,
                    fontWeight: 800,
                    lineHeight: 1.15,
                    color: t.text,
                    lineClamp: 2,
                  }}
                >
                  {n}
                </div>
              </div>
            );
          })}
        </div>
      </Body>
      <CardChips cards={brief.cards ?? []} t={t} />
    </>
  );
}

/** A bare icon in the accent colour, for rows that already carry a step number. */
function IconComposed({ concept, seed, t }: { concept?: string; seed?: string; t: ImageTheme }) {
  const Icon = resolveIcon(concept, seed);
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      <Icon size={38} color={t.accent} strokeWidth={2.4} />
    </div>
  );
}

/** before-after - two panels, the right one carrying the accent. */
function Comparison({ brief, t, category, compact }: { brief: DesignBrief; t: ImageTheme; category: ImageCategory; compact?: boolean }) {
  const nodes = brief.nodes ?? [];
  const icons = brief.icons ?? [];
  // The post decides how its two sides are named: a myth is not a "before",
  // and a problem/fix post labelled BEFORE/AFTER read as the wrong story.
  // clampSideLabels (lib/image-brief.ts) guarantees two short, distinct labels
  // or none at all, so BEFORE / AFTER is only the fallback.
  const [leftLabel, rightLabel] = (brief.sideLabels ?? ["Before", "After"]).map((l) => l.toUpperCase());

  // Even-index nodes argue the left side, odd-index the right. With the usual two
  // nodes that is exactly one line each, and more nodes stack without breaking.
  const left = nodes.filter((_, i) => i % 2 === 0);
  const right = nodes.filter((_, i) => i % 2 === 1);
  const leftIcon = icons[0];
  const rightIcon = icons[1];
  const body = (brief.bodyText ?? "").trim();

  const Panel = ({
    label,
    items,
    icon,
    accent,
  }: {
    label: string;
    items: string[];
    icon?: string;
    accent: boolean;
  }) => (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        flexGrow: 1,
        flexBasis: 0,
        gap: 24,
        backgroundColor: t.surface,
        border: `3px solid ${accent ? t.accent : t.border}`,
        borderRadius: 30,
        padding: 34,
        ...elevation(t, accent ? 2 : 1),
      }}
    >
      <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 16 }}>
        <IconTile concept={icon} seed={label} t={t} size={54} radius={16} />
        <div
          style={{
            display: "flex",
            fontSize: 25,
            fontWeight: 800,
            letterSpacing: 2,
            color: accent ? t.accent : t.textMuted,
          }}
        >
          {label}
        </div>
      </div>
      {/* The panel stretches to fill the frame, so its text centres inside it.
          Left at the top it just moved the dead space from outside the panels
          to inside them. */}
      <div style={{ display: "flex", flexDirection: "column", gap: 16, flexGrow: 1, justifyContent: "center" }}>
        {items.map((item) => (
          <div
            key={item}
            style={{
              display: "flex",
              fontSize: items.length > 2 ? 32 : 37,
              fontWeight: 600,
              lineHeight: 1.25,
              color: accent ? t.text : t.textMuted,
            }}
          >
            {item}
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <>
      <Header brief={brief} t={t} compact={compact} />
      {/* The panels fill the frame, so without this they sat flush under the
          subheadline. */}
      <div style={{ display: "flex", height: 26, flexShrink: 0 }} />
      <Body gap={24}>
        {/* flexGrow so the two panels fill the middle of the frame. Sized to
            their text alone they sat as two short boxes with dead space above
            and below, which is what made the first version look unfinished. */}
        <div style={{ display: "flex", flexDirection: "row", gap: 24, alignItems: "stretch", flexGrow: 1 }}>
          <Panel label={leftLabel} items={left} icon={leftIcon} accent={false} />
          <Panel label={rightLabel} items={right} icon={rightIcon} accent />
        </div>
        {body && (
          <div style={{ display: "flex", fontSize: 31, fontWeight: 400, lineHeight: 1.3, color: t.textMuted }}>
            {body}
          </div>
        )}
      </Body>
      {!body && <CardChips cards={brief.cards ?? []} t={t} />}
    </>
  );
}

/** data-chart - one dominant figure, with the icon that gives it context. */
function StatHero({ brief, t }: { brief: DesignBrief; t: ImageTheme }) {
  const hero = (brief.bodyText || brief.headline).trim();
  const showHeadline = hero !== brief.headline.trim();
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        flexGrow: 1,
        justifyContent: "center",
        alignItems: "center",
        gap: 34,
      }}
    >
      <HeroIcon concept={brief.heroIcon} seed={brief.headline} t={t} size={124} />
      <div
        style={{
          display: "flex",
          fontSize: heroSize(hero),
          fontWeight: 800,
          letterSpacing: -6,
          lineHeight: 1,
          color: t.accent,
          textAlign: "center",
        }}
      >
        {hero}
      </div>
      {showHeadline && <Headline text={brief.headline} t={t} align="center" />}
      <Subhead text={brief.subheadline ?? ""} t={t} align="center" />
      <CardChips cards={brief.cards ?? []} t={t} />
    </div>
  );
}

/** quote-card - the words are the design. */
function QuoteCard({ brief, t }: { brief: DesignBrief; t: ImageTheme }) {
  const quote = (brief.bodyText || brief.headline).trim();
  const attribution = (brief.subheadline ?? "").trim();
  // When the quote is the bodyText, the headline used to vanish: the brief
  // wrote a title for the graphic and nothing printed it. It now sits beside
  // the quote mark as the card's topic line.
  const topic = quote !== brief.headline.trim() ? brief.headline.trim() : "";
  return (
    <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, justifyContent: "center", gap: 40 }}>
      <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 28 }}>
        <IconTile concept={brief.heroIcon} seed={quote} t={t} size={72} radius={22} />
        <div style={{ display: "flex", fontSize: 130, fontWeight: 800, lineHeight: 0.62, color: t.accent }}>
          &ldquo;
        </div>
        {topic && (
          <div
            style={{
              display: "flex",
              flexShrink: 1,
              fontSize: 30,
              fontWeight: 800,
              letterSpacing: 2,
              color: t.accent,
              lineHeight: 1.2,
            }}
          >
            {topic.toUpperCase()}
          </div>
        )}
      </div>
      <div
        style={{
          display: "flex",
          fontSize: heroSize(quote),
          fontWeight: 800,
          lineHeight: 1.14,
          letterSpacing: -2,
          color: t.text,
        }}
      >
        {quote}
      </div>
      {attribution && (
        <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 22 }}>
          <div style={{ display: "flex", width: 72, height: 6, borderRadius: 999, backgroundColor: t.accent }} />
          <div style={{ display: "flex", fontSize: 32, fontWeight: 600, color: t.textMuted }}>{attribution}</div>
        </div>
      )}
    </div>
  );
}

/** playbook-cover - save-bait. The nodes ARE the checklist. */
function Checklist({ brief, t, compact }: { brief: DesignBrief; t: ImageTheme; compact?: boolean }) {
  const items = brief.nodes ?? [];
  const icons = brief.icons ?? [];
  if (items.length === 0) return <Statement brief={brief} t={t} />;

  return (
    <>
      <Header brief={brief} t={t} compact={compact} />
      <Body gap={items.length >= 5 ? 14 : 18}>
        {items.map((item, i) => (
          <div
            key={item}
            style={{
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              gap: 22,
              backgroundColor: t.surface,
              border: `2px solid ${t.border}`,
              borderRadius: 22,
              paddingTop: 18,
              paddingBottom: 18,
              paddingLeft: 22,
              paddingRight: 28,
              ...elevation(t),
            }}
          >
            <div
              style={{
                display: "flex",
                width: 56,
                height: 56,
                borderRadius: 16,
                backgroundColor: t.accent,
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <Tick t={t} />
            </div>
            <div style={{ display: "flex", flexGrow: 1, fontSize: nodeSize(items.length), fontWeight: 600, color: t.text }}>
              {item}
            </div>
            <IconComposed concept={icons[i]} seed={item} t={t} />
          </div>
        ))}
      </Body>
      <CardChips cards={brief.cards ?? []} t={t} />
    </>
  );
}

/** social-screenshot - a believable social card, built rather than imagined. */
function SocialCard({
  brief,
  t,
  author,
}: {
  brief: DesignBrief;
  t: ImageTheme;
  author?: { name?: string | null; headline?: string | null };
}) {
  const name = (author?.name || "").trim() || "Your Name";
  const sub = (author?.headline || "").trim();
  const body = (brief.bodyText || brief.headline).trim();
  const initials =
    name
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase() || "YN";

  return (
    <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, justifyContent: "center" }}>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 34,
          backgroundColor: t.surface,
          border: `2px solid ${t.border}`,
          borderRadius: 36,
          padding: 46,
          ...elevation(t, 2),
        }}
      >
        <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 24 }}>
          <div
            style={{
              display: "flex",
              width: 92,
              height: 92,
              borderRadius: 999,
              backgroundColor: t.accent,
              color: t.onAccent,
              fontSize: 38,
              fontWeight: 800,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {initials}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", fontSize: 38, fontWeight: 800, color: t.text }}>{name}</div>
            {sub && <div style={{ display: "flex", fontSize: 26, fontWeight: 400, color: t.textMuted }}>{cutWords(sub, 54)}</div>}
          </div>
        </div>

        <div style={{ display: "flex", fontSize: body.length > 110 ? 40 : 50, fontWeight: 600, lineHeight: 1.26, color: t.text }}>
          {body}
        </div>

        <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 18 }}>
          <IconComposed concept={brief.heroIcon} seed={body} t={t} />
          <div style={{ display: "flex", flexGrow: 1, height: 2, backgroundColor: t.border }} />
          <div style={{ display: "flex", fontSize: 24, fontWeight: 400, color: t.textMuted }}>
            {brief.subheadline?.trim() || "Post"}
          </div>
        </div>
      </div>
    </div>
  );
}

/** event-banner - one centred, confident statement. */
function Banner({ brief, t }: { brief: DesignBrief; t: ImageTheme }) {
  const cta = (brief.cards ?? [])[0] || "";
  const detail = (brief.nodes ?? []).filter((n) => n !== cta);
  const icons = brief.icons ?? [];
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        flexGrow: 1,
        justifyContent: "center",
        alignItems: "center",
        gap: 36,
      }}
    >
      <HeroIcon concept={brief.heroIcon} seed={brief.headline} t={t} size={140} />
      <Headline text={brief.headline} t={t} align="center" />
      <Subhead text={brief.subheadline ?? ""} t={t} align="center" />

      {detail.length > 0 && (
        <div style={{ display: "flex", flexDirection: "row", flexWrap: "wrap", gap: 16, justifyContent: "center" }}>
          {detail.map((d, i) => (
            <div
              key={d}
              style={{
                display: "flex",
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                paddingTop: 13,
                paddingBottom: 13,
                paddingLeft: 24,
                paddingRight: 28,
                borderRadius: 999,
                border: `2px solid ${t.border}`,
                backgroundColor: t.surface,
                color: t.text,
                fontSize: 28,
                fontWeight: 600,
              }}
            >
              <IconComposed concept={icons[i]} seed={d} t={t} />
              {/* Own element, not a bare string beside the icon: Satori only
                  reports text for an element whose sole child is the string,
                  and the verifier (onNode) reads text from those reports.
                  Lays out identically - a bare string is already its own
                  flex item. */}
              <div style={{ display: "flex" }}>{d}</div>
            </div>
          ))}
        </div>
      )}

      {cta && (
        <div
          style={{
            display: "flex",
            paddingTop: 24,
            paddingBottom: 24,
            paddingLeft: 52,
            paddingRight: 52,
            borderRadius: 999,
            backgroundColor: t.accent,
            color: t.onAccent,
            fontSize: 36,
            fontWeight: 800,
          }}
        >
          {cta}
        </div>
      )}
    </div>
  );
}


/** The photo's box in the satori photo-frame: the full content width, the upper part of the frame. */
export const SATORI_PHOTO_BOX = { width: IMAGE_SIZE - PAD * 2, height: 620 };

/**
 * photo-frame's backup: the user's photo on top, the caption and the facts
 * the post states under it, on the plain page so the verifier can measure them.
 */
function PhotoFrame({ brief, t, photo }: { brief: DesignBrief; t: ImageTheme; photo?: string }) {
  const facts = brief.nodes ?? [];
  const icons = brief.icons ?? [];
  // The caption fills the room under the photo: two lines at most.
  const n = brief.headline.length;
  const size = Math.min(n <= 22 ? 88 : n <= 34 ? 72 : 58, facts.length > 0 ? 72 : 88);
  return (
    <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, gap: 26 }}>
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} width={SATORI_PHOTO_BOX.width} height={SATORI_PHOTO_BOX.height} style={{ borderRadius: 28 }} />
      ) : (
        <div style={{ display: "flex", width: SATORI_PHOTO_BOX.width, height: SATORI_PHOTO_BOX.height, borderRadius: 28, backgroundColor: t.surface }} />
      )}
      <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, justifyContent: "center", gap: 22 }}>
        <div style={{ display: "flex", fontSize: size, fontWeight: 800, lineHeight: 1.08, letterSpacing: -1.5, color: t.text, textWrap: "balance" }}>{brief.headline}</div>
        {facts.length > 0 && (
          <div style={{ display: "flex", flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
            {facts.map((d, i) => (
              <div
                key={d}
                style={{
                  display: "flex",
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                  paddingTop: 10,
                  paddingBottom: 10,
                  paddingLeft: 20,
                  paddingRight: 24,
                  borderRadius: 999,
                  backgroundColor: t.surface,
                  color: t.text,
                  fontSize: 26,
                  fontWeight: 600,
                }}
              >
                <IconComposed concept={icons[i]} seed={d} t={t} />
                <div style={{ display: "flex" }}>{d}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Dispatch + render ───────────────────────────────────────────────────────

function Layout({ category, brief, t, author, compact, photo }: RenderOptions & { t: ImageTheme; compact?: boolean }) {
  if (category.id === "photo-frame") return <PhotoFrame brief={brief} t={t} photo={photo} />;
  switch (category.genApproach) {
    case "diagram":
      if (category.id === "flowchart-framework" && !compact) return <Flowchart brief={brief} t={t} />;
      if (category.id === "mind-map" && !compact) return <MindMap brief={brief} t={t} />;
      return <Diagram brief={brief} t={t} compact={compact} />;
    case "comparison":
      return <Comparison brief={brief} t={t} category={category} compact={compact} />;
    case "banner":
      return <Banner brief={brief} t={t} />;
    case "text-card":
      // The four text-card categories want genuinely different shapes, so they
      // branch on id rather than sharing one generic card.
      if (category.id === "data-chart") return <DataChart brief={brief} t={t} />;
      if (category.id === "quote-card") return <QuoteCard brief={brief} t={t} />;
      if (category.id === "social-screenshot") return <SocialCard brief={brief} t={t} author={author} />;
      return <Checklist brief={brief} t={t} compact={compact} />;
    case "designed-infographic":
    default:
      return <Infographic brief={brief} t={t} compact={compact} />;
  }
}

/**
 * Render one designed post image to a PNG buffer.
 *
 * Deterministic for a given brief: the same input always produces the same image,
 * which is what makes a carousel look like one set.
 */
// ─── Hybrid composition ──────────────────────────────────────────────────────
//
// A code-rendered graphic has exact text but no imagery, and a purely generated
// one has imagery but unreliable text. The hybrid takes both: the image model
// draws a TEXT-FREE picture, and the text layer is composited on top in code.
//
// Two compositions, chosen by how much text the format carries:
//
//   "scrim" - the picture fills the frame and the text sits over a gradient of
//     the theme's own background colour. Used where there are only a few words
//     (a quote, a stat, a banner, a hook or takeaway slide), because that is
//     where a full-bleed photograph genuinely lifts the design.
//
//   "split" - the picture occupies a band at the top and the content sits below
//     it on a solid field. Used for lists and comparisons: a five-row checklist
//     over a photograph is unreadable no matter how heavy the scrim, and
//     readability is not something to trade away for atmosphere.
//
// The band shrinks as the list grows, so a five-item layout still breathes.

type Composition = "solid" | "scrim" | "split";

function compositionFor(opts: RenderOptions): Composition {
  if (!opts.background) return "solid";
  const nodes = opts.brief.nodes?.length ?? 0;
  const { genApproach, id } = opts.category;

  // Text-light formats, and any slide with nothing to list, carry a full picture.
  if (genApproach === "banner") return "scrim";
  if (genApproach === "text-card" && id !== "playbook-cover" && id !== "social-screenshot") return "scrim";
  if (nodes === 0) return "scrim";

  // A social screenshot is meant to look like a real UI card; a photograph
  // behind it breaks the illusion, so it keeps a plain field.
  if (id === "social-screenshot") return "solid";

  return "split";
}

/** Breathing room between the picture and the content below it. */
const SPLIT_GAP = 16;

/** How much of the frame the picture gets in a split, by how long the list is. */
function imageBandHeight(nodeCount: number): number {
  if (nodeCount <= 3) return Math.round(IMAGE_SIZE * 0.3);
  if (nodeCount === 4) return Math.round(IMAGE_SIZE * 0.26);
  return Math.round(IMAGE_SIZE * 0.22);
}

/**
 * Render one designed post image to a PNG buffer.
 *
 * With `background`, the text layer is drawn with transparent regions and
 * composited over that picture. Without it - no background was requested, or
 * the image model failed - the same layouts render on a solid themed field, so
 * a picture that never arrives costs quality, never the whole image.
 *
 * Deterministic for a given brief and background, which is what makes a
 * carousel look like one set.
 */
export async function renderDesignedImage(opts: RenderOptions): Promise<Buffer> {
  const t = renderThemeFor(opts);
  const composition = compositionFor(opts);

  // Reserve a strip at the bottom when the carousel indicator is present, so it
  // never collides with the layout's own content.
  const dotStrip = opts.slide ? 52 : 0;
  const band = composition === "split" ? imageBandHeight(opts.brief.nodes?.length ?? 0) : 0;
  const fade = 90;

  const content = (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        // Satori follows the CSS default of content-box, NOT border-box. Sizing
        // the content box explicitly and spacing it with a margin is what keeps
        // the layout inside the frame - with `width: 100%` plus padding, every
        // child was laid out 152px too wide and clipped at the right edge.
        width: IMAGE_SIZE - PAD * 2,
        // In a split the content owns everything below the picture, so its box
        // is measured from the band rather than from the whole frame - computing
        // it from the frame left the chips crowded against the bottom edge.
        height:
          composition === "split"
            ? IMAGE_SIZE - band - PAD - dotStrip - SPLIT_GAP
            : IMAGE_SIZE - PAD * 2 - dotStrip,
        marginLeft: PAD,
        marginRight: PAD,
        marginTop: composition === "split" ? SPLIT_GAP : PAD,
        marginBottom: PAD,
        flexShrink: 0,
        // Positioned so it paints ABOVE the scrim. Both are in the same stacking
        // context and CSS paints positioned elements over in-flow ones no matter
        // what the document order is - without this the gradient washed straight
        // over the type and the words vanished into the photograph.
        position: "relative",
        zIndex: 1,
      }}
    >
      <Layout {...opts} t={t} compact={composition === "split"} />
    </div>
  );

  const svg = await satori(
    (
      <div
        style={{
          position: "relative",
          display: "flex",
          flexDirection: "column",
          width: IMAGE_SIZE,
          height: IMAGE_SIZE,
          // Transparent in hybrid mode so the picture underneath shows through;
          // the solid field is painted by the panels below instead.
          backgroundColor: composition === "solid" ? t.bg : "rgba(0,0,0,0)",
          fontFamily: FONT_FAMILY,
        }}
      >
        {composition === "scrim" && (
          // One gradient across the whole frame: light at the top so the picture
          // reads, almost opaque lower down where the words are.
          <div
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: IMAGE_SIZE,
              height: IMAGE_SIZE,
              display: "flex",
              // Weighted hard towards the bottom two thirds, where the type
              // actually sits. A gentler ramp left a light theme's charcoal text
              // sitting on a sunlit photograph with almost no contrast - the
              // picture is atmosphere, legibility is not negotiable.
              backgroundImage: `linear-gradient(180deg, ${withAlpha(t.bg, 0.4)} 0%, ${withAlpha(
                t.bg,
                0.88
              )} 38%, ${withAlpha(t.bg, 0.97)} 70%, ${t.bg} 100%)`,
            }}
          />
        )}

        {composition === "split" && (
          <>
            {/* The picture shows through this band untouched. */}
            <div style={{ display: "flex", width: IMAGE_SIZE, height: band - fade, flexShrink: 0 }} />
            {/* Then it dissolves into the solid field rather than cutting hard. */}
            <div
              style={{
                display: "flex",
                width: IMAGE_SIZE,
                height: fade,
                backgroundImage: `linear-gradient(180deg, ${withAlpha(t.bg, 0)} 0%, ${withAlpha(
                  t.bg,
                  0.86
                )} 55%, ${t.bg} 100%)`,
              }}
            />
            {/* Solid field for the content, kept in normal flow. As an absolute
                panel it painted over the content underneath it and the layout
                came out blank below the picture. */}
            <div
              style={{
                display: "flex",
                width: IMAGE_SIZE,
                height: IMAGE_SIZE - band,
                backgroundColor: t.bg,
                position: "absolute",
                top: band,
                left: 0,
                zIndex: 0,
              }}
            />
          </>
        )}

        {content}

        {/* Pinned to the frame, not to the content: a centred layout would
            otherwise pull the indicator up next to the headline. */}
        {opts.slide && (
          <div
            style={{
              position: "absolute",
              bottom: PAD * 0.7,
              left: 0,
              width: IMAGE_SIZE,
              display: "flex",
              justifyContent: "center",
            }}
          >
            <SlideDots slide={opts.slide} t={t} />
          </div>
        )}
      </div>
    ),
    {
      width: IMAGE_SIZE,
      height: IMAGE_SIZE,
      // Inter, then Hindi and emoji fallbacks (see lib/og-fonts.ts for why they
      // are not loaded lazily through loadAdditionalAsset).
      fonts: getRenderFonts(),
      // Glyphs become <path> data, so the SVG below needs no font support from
      // the rasteriser and renders identically on every platform.
      embedFont: true,
      // Undefined unless a verifier asked for the layout; Satori then skips it.
      onNodeDetected: opts.onNode,
    }
  );

  const overlay = await sharp(Buffer.from(svg)).png().toBuffer();
  if (!opts.background) return overlay;

  // `cover` so a model that returns a slightly off-square image still fills the
  // frame rather than letterboxing into it.
  return sharp(opts.background)
    .resize(IMAGE_SIZE, IMAGE_SIZE, { fit: "cover", position: "centre" })
    .composite([{ input: overlay }])
    .png()
    .toBuffer();
}
