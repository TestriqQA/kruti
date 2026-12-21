import { html, raw, type SafeHtml } from "@/lib/render/html";
import { mix } from "@/lib/render/document";
import { fitText, lineHeightFor, widthEm } from "@/lib/render/type";
import { chips, chipsCss, chipsHeight, head, headCss, headHeight, iconSvg, labelPx } from "@/lib/render/parts";
import type { ImageSpec } from "@/lib/image-spec";
import type { ImageTheme } from "@/lib/image-themes";
import type { ChartPoint } from "@/lib/render-card";
import type { BrowserTemplate } from "@/lib/render/templates/types";

/**
 * data-chart: the post's own figures (chart), or its one big figure or claim
 * (bodyText) when there is nothing to compare.
 *
 *   0 plot   - columns, an area line or a ring, on the page
 *   1 poster - the figure that matters set huge on the accent colour, the
 *              rest as a small chart under it
 *   2 panel  - a dashboard card: capsules, a dotted line or a 100-dot grid
 *
 * Every scale starts at zero: a cut axis draws a 3% difference as a cliff.
 * Numbers and names are HTML over a box of known size, never text in an SVG.
 */

interface Look {
  /** The solid colour behind the chart. */
  page: string;
  fg: string;
  muted: string;
  /** The figure that matters, and the others. */
  hot: string;
  soft: string;
  grid: string;
}

interface Drawing {
  css: string;
  body: SafeHtml;
}

/** Names that put the points in time order. */
const WHEN = /^(?:(?:jan|feb|mar|apr|may|june?|july?|aug|sept?|oct|nov|dec)[a-z]*\.?(?: \d{2,4})?|(?:fy ?)?(?:19|20)\d{2}|q[1-4](?: \d{2,4})?|(?:week|day|month|year|sprint) ?\d+|before|after|then|now|today)$/i;

/** The point a chart is about: the latest when they run in time, otherwise the largest. */
function leadOf(spec: ImageSpec): number {
  const points = spec.chart!.points;
  const { kind } = spec.chart!;
  if (kind === "line" || (kind === "bar" && points.every((p) => WHEN.test(p.label.trim())))) return points.length - 1;
  return points.reduce((best, p, i) => (p.value > points[best].value ? i : best), 0);
}

/** Shares of a whole, largest first, so the strongest shade is the one the hero names. */
const sharesOf = (spec: ImageSpec) => [...spec.chart!.points].sort((a, b) => b.value - a.value);

const peak = (points: ChartPoint[]) => Math.max(...points.map((p) => p.value));

/** Whether every name fits under a column of this width, in two lines and with no word cut. */
function namesFit(points: ChartPoint[], width: number): boolean {
  return points.every((p) => p.label.split(/\s+/).every((w) => widthEm(w) * 22 <= width - 16));
}

/** Size of the figures over columns of equal width. */
const valPx = (points: ChartPoint[], colW: number) => labelPx(points.map((p) => p.display), colW - 12, 60, points.length <= 3 ? 56 : 42, 24);

/** A bar's length: a small figure still shows, a zero does not. */
const barPx = (points: ChartPoint[], value: number, full: number) => (value > 0 ? Math.max(10, Math.round((value / peak(points)) * full)) : 0);

/** Names and figures under or over columns of equal width. */
function columnType(points: ChartPoint[], colW: number, look: Look): string {
  return `
.name{font-weight:600;font-size:${labelPx(points.map((p) => p.label), colW - 14, 62, 27, 21)}px;line-height:1.16;text-align:center;color:${look.muted}}
.val{font-weight:800;font-size:${valPx(points, colW)}px;line-height:1.1;letter-spacing:-.02em;white-space:nowrap;color:${look.fg}}`;
}

function columns(spec: ImageSpec, look: Look, w: number, h: number, capsule: boolean): Drawing {
  const points = spec.chart!.points;
  const lead = leadOf(spec);
  const colW = w / points.length;
  const barW = Math.min(capsule ? 112 : 168, colW * (capsule ? 0.54 : 0.66));
  const plot = h - 78 - 72;
  const css = `
.chart{position:relative;flex:none;width:${w}px;height:${h}px}
.lines{position:absolute;left:0;right:0;top:72px;height:${plot}px;border-bottom:4px solid ${look.fg};background:repeating-linear-gradient(to bottom,${look.grid} 0 2px,transparent 2px ${plot / 4}px)}
.cols{position:absolute;inset:0;display:flex}
.col{width:${colW}px;height:${h}px;display:flex;flex-direction:column;align-items:center}
.up{flex:none;height:${72 + plot}px;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:10px}
.track{position:relative;display:flex;align-items:flex-end;width:${barW}px;height:${plot}px;border-radius:26px;background:${look.grid};overflow:hidden}
.fill{width:${barW}px;border-radius:16px 16px 0 0;background:${look.soft}}
.hot{background:${look.hot}}
.cap .lines{display:none}
.name{padding-top:14px}
.hotval{color:${look.hot}}
${columnType(points, colW, look)}
.val.hotval{color:${look.hot}}`;
  const body = html`<div class="${capsule ? "chart cap" : "chart"}"><div class="lines"></div><div class="cols">${points.map((p, i) => {
    const px = barPx(points, p.value, plot);
    const fill = html`<div class="${i === lead ? "fill hot" : "fill"}" style="height:${px}px"></div>`;
    return html`<div class="col"><div class="up"><div class="${i === lead ? "val hotval" : "val"}">${p.display}</div>${capsule ? html`<div class="track">${fill}</div>` : fill}</div><div class="name">${p.label}</div></div>`;
  })}</div></div>`;
  return { css, body };
}

function bars(spec: ImageSpec, look: Look, w: number, h: number): Drawing {
  const points = spec.chart!.points;
  const lead = leadOf(spec);
  const row = Math.min(150, h / points.length);
  const thick = Math.min(56, row - 56);
  const figPx = row < 100 ? 34 : 42;
  const valW = Math.max(...points.map((p) => widthEm(p.display))) * figPx + 8;
  const css = `
.chart{flex:none;width:${w}px;height:${h}px;display:flex;flex-direction:column;justify-content:space-evenly}
.row{flex:none;height:${row}px;display:flex;flex-direction:column;justify-content:center;gap:7px}
.name{font-weight:600;font-size:${row < 100 ? 25 : 30}px;line-height:1.2;color:${look.fg}}
.line{display:flex;align-items:center;gap:20px}
.fill{flex:none;height:${thick}px;border-radius:0 ${thick / 3}px ${thick / 3}px 0;background:${look.soft}}
.hot{background:${look.hot}}
.val{font-weight:800;font-size:${figPx}px;line-height:1.05;letter-spacing:-.02em;white-space:nowrap;color:${look.fg}}`;
  const body = html`<div class="chart">${points.map(
    (p, i) => html`<div class="row"><div class="name">${p.label}</div><div class="line"><div class="${i === lead ? "fill hot" : "fill"}" style="width:${barPx(points, p.value, w - valW - 20)}px"></div><div class="val">${p.display}</div></div></div>`
  )}</div>`;
  return { css, body };
}

/** Null when the line swings too hard for its figures to stand clear beside their points: bars say it better. */
function lineChart(spec: ImageSpec, look: Look, w: number, h: number, dotted: boolean): Drawing | null {
  const points = spec.chart!.points;
  const colW = w / points.length;
  const top = 86;
  const plot = h - top - 82;
  const base = top + plot;
  const xy = points.map((p, i) => [Math.round(colW * (i + 0.5)), Math.round(base - (p.value / peak(points)) * plot)]);
  // Straight between the points: a smoothed curve would show values nobody measured.
  const path = xy.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x} ${y}`).join("");
  const last = points.length - 1;
  // Each figure takes the clear spot nearest its point: off the line, off the other figures.
  const px = valPx(points, colW);
  const tall = px * 1.1 + 4;
  const lineY = (x: number) => {
    const k = Math.min(last - 1, Math.max(0, Math.floor(x / colW - 0.5)));
    return xy[k][1] + ((x - xy[k][0]) / colW) * (xy[k + 1][1] - xy[k][1]);
  };
  const taken: { l: number; r: number; t: number; b: number }[] = [];
  const spots = xy.map(([x, y], i) => {
    const wide = Math.min(colW, widthEm(points[i].display) * px + 20);
    let best = { cost: Infinity, l: 0, t: 0, clear: false };
    for (const above of [true, false])
      for (const dy of [26, 40, 60])
        for (const dx of [0, -0.25, 0.25, -0.5, 0.5, -0.62, 0.62]) {
          const l = Math.min(w - wide, Math.max(0, x - wide / 2 + dx * wide));
          const t = above ? y - dy - tall : y + dy;
          if (t < 0 || t + tall > base - 6) continue;
          let hits = 0;
          for (let at = Math.max(l - 8, xy[0][0]); at <= Math.min(l + wide + 8, xy[last][0]); at += 4) {
            const ly = lineY(at);
            if (ly > t - 10 && ly < t + tall + 10) hits++;
          }
          const clash = taken.some((o) => l < o.r + 10 && l + wide > o.l - 10 && t < o.b + 4 && t + tall > o.t - 4);
          const cost = (clash ? 10000 : 0) + hits * 20 + Math.abs(l + wide / 2 - x) + dy + (above ? 0 : 30);
          if (cost < best.cost) best = { cost, l, t, clear: hits === 0 && !clash };
        }
    taken.push({ l: best.l, r: best.l + wide, t: best.t, b: best.t + tall });
    return { ...best, wide };
  });
  if (spots.some((s) => !s.clear)) return null;
  const css = `
.chart{position:relative;flex:none;width:${w}px;height:${h}px}
.chart svg{position:absolute;left:0;top:0}
.at{position:absolute;display:flex;justify-content:center}
.val{padding:2px 10px;border-radius:12px}
.names{position:absolute;left:0;top:${base + 16}px;display:flex}
.names>div{width:${colW}px;display:flex;justify-content:center}
${columnType(points, colW, look)}
.last{background:${look.hot};color:${look.page}}`;
  const body = html`<div class="chart"><svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" fill="none" stroke-linecap="round" stroke-linejoin="round">
<defs><linearGradient id="a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${look.hot}" stop-opacity=".42"/><stop offset="1" stop-color="${look.hot}" stop-opacity=".03"/></linearGradient></defs>
${dotted ? xy.map(([x, y]) => html`<path d="M${x} ${y}V${base}" stroke="${look.soft}" stroke-width="4" stroke-dasharray="2 14"/>`) : [0, 1, 2, 3].map((k) => html`<path d="M0 ${top + (plot * k) / 4}H${w}" stroke="${look.grid}" stroke-width="2"/>`)}
${dotted ? "" : html`<path d="${path}L${xy[last][0]} ${base}L${xy[0][0]} ${base}z" fill="url(#a)"/>`}
<path d="M0 ${base}H${w}" stroke="${look.fg}" stroke-width="4"/><path d="${path}" stroke="${look.hot}" stroke-width="10"/>
${xy.map(([x, y], i) => html`<circle cx="${x}" cy="${y}" r="${i === last ? 18 : 13}" fill="${i === last ? look.hot : look.page}" stroke="${look.hot}" stroke-width="7"/>`)}</svg>
${spots.map((s, i) => html`<div class="at" style="left:${Math.round(s.l)}px;top:${Math.round(s.t)}px;width:${Math.ceil(s.wide)}px"><div class="${i === last ? "val last" : "val"}">${points[i].display}</div></div>`)}
<div class="names">${points.map((p) => html`<div><div class="name">${p.label}</div></div>`)}</div></div>`;
  return { css, body };
}

/** Four shades from the hot colour towards the page, clearly apart from each other. */
const shades = (look: Look) => [0, 0.36, 0.6, 0.78].map((k) => mix(look.hot, look.page, k));

function legend(points: ChartPoint[], look: Look, big: number, from = 0): Drawing {
  const tones = shades(look);
  // A single share is already written in the ring or above the bar: name it, do not repeat it.
  if (points.length === 1) {
    return {
      css: `
.legend{flex:1;min-width:0}
.only{font-weight:800;font-size:${labelPx([points[0].label], 330, 200, 64, 34)}px;line-height:1.12;letter-spacing:-.02em;color:${look.fg}}`,
      body: html`<div class="legend"><div class="only">${points[0].label}</div></div>`,
    };
  }
  return {
    css: `
.legend{flex:1;min-width:0;display:flex;flex-direction:column;justify-content:center;gap:26px}
.key{display:flex;align-items:flex-start;gap:20px}
.dot{flex:none;width:34px;height:34px;margin-top:10px;border-radius:10px;border:2px solid ${look.hot}}
.val{font-weight:800;font-size:${big}px;line-height:1.1;letter-spacing:-.02em;color:${look.fg}}
.name{font-weight:600;font-size:29px;line-height:1.22;color:${look.muted}}`,
    body: html`<div class="legend">${points.map((p, i) => i < from ? "" : html`<div class="key"><div class="dot" style="background:${tones[i]}"></div><div><div class="val">${p.display}</div><div class="name">${p.label}</div></div></div>`)}</div>`,
  };
}

function ring(spec: ImageSpec, look: Look, w: number, h: number): Drawing {
  const points = sharesOf(spec);
  const size = Math.min(h, 520);
  const r = size / 2 - 52;
  const c = 2 * Math.PI * r;
  const tones = shades(look);
  const lead = points[0];
  const key = legend(points, look, points.length >= 4 ? 46 : 56);
  let start = 0;
  const arcs = points.map((p, i) => {
    const len = (p.value / 100) * c;
    const arc = html`<circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="${tones[i]}" stroke-dasharray="${Math.max(2, len - (points.length > 1 ? 6 : 0)).toFixed(1)} ${c.toFixed(1)}" stroke-dashoffset="${(-start).toFixed(1)}"/>`;
    start += len;
    return arc;
  });
  const css = `
.chart{flex:none;width:${w}px;height:${h}px;display:flex;align-items:center;gap:60px}
.ring{position:relative;flex:none;width:${size}px;height:${size}px}
.ring svg{position:absolute;left:0;top:0;transform:rotate(-90deg)}
.mid{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:${fitText(lead.display, { width: size - 236, height: 200, min: 44, max: 116, lineHeight: 1 }).size}px;letter-spacing:-.04em;color:${look.fg}}
${key.css}`;
  const body = html`<div class="chart"><div class="ring"><svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" fill="none" stroke-width="96"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="${look.grid}"/>${arcs}</svg><div class="mid">${lead.display}</div></div>${key.body}</div>`;
  return { css, body };
}

/** Percentages as one bar cut into shares. */
function strip(spec: ImageSpec, look: Look, w: number, h: number): Drawing {
  const points = sharesOf(spec);
  const tones = shades(look);
  // The hero above names the first share; the key covers the others.
  const key = points.length > 1 ? legend(points, look, 46, 1) : { css: "", body: "" };
  const css = `
.chart{flex:none;width:${w}px;height:${h}px;display:flex;flex-direction:column;justify-content:center;gap:40px}
.strip{flex:1;min-height:0;max-height:300px;display:flex;border-radius:24px;overflow:hidden;background:${look.page};border:3px solid ${look.hot}}
.strip i{border-right:3px solid ${look.page}}
${points.reduce((sum, p) => sum + p.value, 0) > 99 ? ".strip i:last-child{border-right:0;flex:1}" : ""}
${key.css}
.legend{flex:none;display:grid;grid-template-columns:repeat(${Math.max(1, points.length - 1)},1fr);gap:26px 40px}`;
  const body = html`<div class="chart"><div class="strip">${points.map((p, i) => html`<i style="width:${p.value}%;background:${tones[i]}"></i>`)}</div>${key.body}</div>`;
  return { css, body };
}

/** Percentages as a hundred dots; each share takes its whole number of them. */
function dots(spec: ImageSpec, look: Look, w: number, h: number): Drawing {
  const points = sharesOf(spec);
  const tones = shades(look);
  const size = Math.min(h, 500);
  const one = points.length === 1;
  const pitch = size / 10;
  // Whole dots by largest remainder; a share with a key colour has at least one dot.
  const counts = points.map((p) => (p.value > 0 ? Math.max(1, Math.floor(p.value)) : 0));
  const total = Math.min(100, Math.round(points.reduce((a, p) => a + p.value, 0)));
  const byRest = points.map((_, i) => i).sort((a, b) => points[b].value - counts[b] - (points[a].value - counts[a]));
  let left = total - counts.reduce((a, c) => a + c, 0);
  for (let k = 0; left > 0; k++, left--) counts[byRest[k % byRest.length]]++;
  if (left < 0) counts[0] += left;
  const ends = counts.map((_, i) => counts.slice(0, i + 1).reduce((a, c) => a + c, 0));
  const key = one
    ? {
        css: `
.legend{flex:1;min-width:0;display:flex;flex-direction:column;gap:10px}
.val{font-weight:800;font-size:${fitText(points[0].display, { width: 280, height: 150, min: 60, max: 124, lineHeight: 1, letterSpacingEm: -0.04 }).size}px;line-height:1;letter-spacing:-.04em;color:${look.hot}}
.name{font-weight:600;font-size:${labelPx([points[0].label], 270, 120, 38, 26)}px;line-height:1.2;color:${look.fg}}`,
        body: html`<div class="legend"><div class="val">${points[0].display}</div><div class="name">${points[0].label}</div></div>`,
      }
    : legend(points, look, points.length >= 4 ? 46 : 60);
  const css = `
.chart{flex:none;width:${w}px;height:${h}px;display:flex;align-items:center;gap:56px}
.chart>svg{flex:none}
${key.css}`;
  const body = html`<div class="chart"><svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">${Array.from({ length: 100 }, (_, i) => {
    const owner = ends.findIndex((e) => i < e);
    return html`<circle cx="${((i % 10) + 0.5) * pitch}" cy="${(Math.floor(i / 10) + 0.5) * pitch}" r="${pitch * 0.4}" fill="${owner < 0 ? look.grid : tones[owner]}"/>`;
  })}</svg>${key.body}</div>`;
  return { css, body };
}

/** Quiet shapes behind a lone figure; the colour is set by `.deco`. */
const RINGS = raw(`<svg viewBox="0 0 620 620" width="620" height="620" fill="none" stroke="currentColor" stroke-width="44">${[70, 160, 250].map((r) => `<circle cx="340" cy="340" r="${r}"/>`).join("")}</svg>`);
const DOTS = raw(`<svg viewBox="0 0 480 480" width="480" height="480" fill="currentColor">${Array.from({ length: 64 }, (_, i) => `<circle cx="${(i % 8) * 60 + 30}" cy="${Math.floor(i / 8) * 60 + 30}" r="${4 + ((i % 8) + Math.floor(i / 8)) * 1.5}"/>`).join("")}</svg>`);

/** The one big figure, or the post's claim when it has no figure. */
function figure(spec: ImageSpec, look: Look, w: number, h: number, art: SafeHtml): Drawing {
  const short = spec.bodyText.length <= 14;
  const lh = lineHeightFor(spec.bodyText, short ? 1 : 1.12);
  const fit = fitText(spec.bodyText, { width: w, height: h - 30, min: 40, max: short ? 460 : 104, lineHeight: lh, letterSpacingEm: short ? -0.05 : -0.03 });
  const css = `
.chart{position:relative;flex:none;width:${w}px;height:${h}px;display:flex;align-items:center}
.chips,.source{position:relative}
.deco{position:absolute;right:-90px;bottom:-110px;color:${mix(look.page, look.hot, short ? 0.14 : 0.07)}}
.deco svg{display:block}
.big{position:relative;font-weight:800;font-size:${fit.size}px;line-height:${lh};letter-spacing:${short ? "-.05em" : "-.03em"};text-wrap:balance;color:${look.hot}}`;
  return { css, body: html`<div class="chart"><div class="deco">${art}</div><div class="big">${spec.bodyText}</div></div>` };
}

function footOf(spec: ImageSpec): { height: number; body: SafeHtml | string } {
  const note = spec.chart?.note;
  if (note) return { height: note.length > 62 ? 92 : 58, body: html`<div class="source">${note}</div>` };
  if (spec.cards.length === 0) return { height: 0, body: "" };
  return { height: chipsHeight(spec.cards, 840) + 34, body: chips(spec.cards) };
}

const sourceCss = (color: string) => `
.source{flex:none;font-size:26px;line-height:1.32;color:${color}}`;

function plotPage(spec: ImageSpec, t: ImageTheme) {
  const look: Look = { page: t.bg, fg: t.text, muted: t.textMuted, hot: t.accent, soft: mix(t.bg, t.accent, 0.42), grid: mix(t.bg, t.text, 0.1) };
  const box = { width: 790, height: 156, max: 74 };
  const foot = footOf(spec);
  const h = 1080 - 126 - Math.max(116, headHeight(spec, box)) - 44 - foot.height;
  const points = spec.chart?.points ?? [];
  const art = !spec.chart
    ? // The money icon is a dollar: it must not stand behind an amount in another currency.
      figure(spec, look, 936, h, /[₹€£¥]/.test(spec.bodyText) ? RINGS : iconSvg(spec.heroIcon, spec.headline, 520, 1.6))
    : spec.chart.kind === "donut"
      ? ring(spec, look, 936, h)
      : spec.chart.kind === "line" && namesFit(points, 936 / points.length)
        ? lineChart(spec, look, 936, h, false) ?? columns(spec, look, 936, h, false)
        : spec.chart.kind === "bar" && namesFit(points, 936 / points.length)
          ? columns(spec, look, 936, h, false)
          : bars(spec, look, 936, h);
  const css = `
.page{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:space-between;padding:64px 72px 58px}
.top{flex:none;display:flex;align-items:flex-start;justify-content:space-between;gap:34px}
.badge{flex:none;width:112px;height:112px;border-radius:30px;display:flex;align-items:center;justify-content:center;background:${t.accent};color:${t.onAccent}}
${headCss(spec, t, box)}
.top .head{flex:1;min-width:0}
${art.css}
${sourceCss(t.textMuted)}
${chipsCss(mix(t.bg, t.accent, 0.14), t.text)}`;
  const body = html`<div class="page"><div class="top">${head(spec)}<div class="badge">${iconSvg(spec.heroIcon, spec.headline, 62)}</div></div>${art.body}${foot.body}</div>`;
  return { css, body };
}

function poster(spec: ImageSpec, t: ImageTheme) {
  const look: Look = { page: t.accent, fg: t.onAccent, muted: t.onAccent, hot: t.onAccent, soft: mix(t.accent, t.onAccent, 0.5), grid: mix(t.accent, t.onAccent, 0.18) };
  const box = { width: 936, height: 140, max: 66 };
  const foot = footOf(spec);
  const points = spec.chart?.points ?? [];
  const room = 1080 - 122 - headHeight(spec, box) - 60 - foot.height;
  // The chart keeps the height it needs; the hero takes what is left, or goes.
  const need = spec.chart?.kind === "donut" ? 230 : spec.chart?.kind === "line" ? Math.max(330, points.length * 80) : points.length * 80;
  const heroH = spec.chart ? [268, 200, 0].find((x) => room - x >= need) ?? 0 : 0;
  const lead = heroH > 0 ? points[leadOf(spec)] : null;
  const h = room - heroH;
  const art = !spec.chart
    ? figure(spec, look, 936, h, RINGS)
    : spec.chart.kind === "donut"
      ? strip(spec, look, 936, h)
      : spec.chart.kind === "line" && namesFit(points, 936 / points.length)
        ? lineChart(spec, look, 936, h, false) ?? bars(spec, look, 936, h)
        : bars(spec, look, 936, h);
  const css = `
.page{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:space-between;padding:62px 72px 56px;background:${t.accent};color:${t.onAccent}}
${headCss(spec, t, { ...box, color: t.onAccent, muted: t.onAccent })}
.hero{flex:none;height:${heroH - 24}px;display:flex;align-items:flex-end;gap:30px}
.huge{font-weight:800;font-size:${lead ? fitText(lead.display, { width: 620, height: heroH - 30, min: 90, max: heroH < 268 ? 170 : 236, lineHeight: 1, letterSpacingEm: -0.05 }).size : 0}px;line-height:.95;letter-spacing:-.05em;white-space:nowrap;color:${t.onAccent}}
.what{padding-bottom:18px;font-weight:600;font-size:38px;line-height:1.16;color:${t.onAccent}}
${art.css}
${sourceCss(t.onAccent)}
${chipsCss(t.onAccent, t.accent)}`;
  const body = html`<div class="page">${head(spec)}${lead ? html`<div class="hero"><div class="huge">${lead.display}</div><div class="what">${lead.label}</div></div>` : ""}${art.body}${foot.body}</div>`;
  return { css, body };
}

function panel(spec: ImageSpec, t: ImageTheme) {
  const dark = t.mode === "dark";
  const card = dark ? t.surface : "#FFFFFF";
  const look: Look = { page: card, fg: t.text, muted: t.textMuted, hot: t.accent, soft: mix(card, t.accent, 0.5), grid: mix(card, t.text, 0.09) };
  const box = { width: 820, height: 146, max: 66 };
  const foot = footOf(spec);
  const w = 840;
  const h = 1080 - 96 - 116 - headHeight(spec, box) - 44 - foot.height;
  const points = spec.chart?.points ?? [];
  const art = !spec.chart
    ? figure(spec, look, w, h, DOTS)
    : spec.chart.kind === "donut"
      ? dots(spec, look, w, h)
      : !namesFit(points, w / points.length)
        ? bars(spec, look, w, h)
        : spec.chart.kind === "line"
          ? lineChart(spec, look, w, h, true) ?? columns(spec, look, w, h, true)
          : columns(spec, look, w, h, true);
  const css = `
.wall{position:absolute;inset:0;background:${dark ? t.bg : mix(t.accent, t.bg, 0.2)}}
.card{position:absolute;inset:48px;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between;padding:60px 72px 54px;border-radius:44px;background:${card};border:1.5px solid ${dark ? t.border : card};box-shadow:0 34px 70px -24px rgba(0,0,0,.45)}
${headCss(spec, t, box)}
${art.css}
${sourceCss(t.textMuted)}
${chipsCss(mix(card, t.accent, 0.14), t.text)}`;
  const body = html`<div class="wall"></div><div class="card">${head(spec)}${art.body}${foot.body}</div>`;
  return { css, body };
}

const LAYOUTS = [plotPage, poster, panel];

export const dataChart: BrowserTemplate = ({ spec, theme }) => {
  // No chart and no figure: the headline is the one thing to set large.
  const drawn = spec.chart || spec.bodyText ? spec : { ...spec, headline: "", bodyText: spec.headline };
  return LAYOUTS[(spec.variant ?? 0) % LAYOUTS.length](drawn, theme);
};
