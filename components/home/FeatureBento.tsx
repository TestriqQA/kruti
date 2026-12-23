"use client";

import { CalendarDays, Check, Clock, Linkedin, Mail, PencilLine, Send } from "lucide-react";
import { features, sampleDays, sampleImages } from "./content";
import { Reveal, SECTION, SectionHeading, StageChip, WRAP } from "./ui";

type FeatureKey = (typeof features)[number]["key"];

function feature(key: FeatureKey) {
  const f = features.find((x) => x.key === key);
  if (!f) throw new Error(`Unknown feature: ${key}`);
  return f;
}

function sampleImage(src: string) {
  const img = sampleImages.find((x) => x.src === src);
  if (!img) throw new Error(`Unknown sample image: ${src}`);
  return img;
}

const TILE = "group relative flex h-full w-full flex-col overflow-hidden rounded-3xl border p-7 transition-transform duration-300 hover:-translate-y-1 motion-reduce:transition-none motion-reduce:hover:translate-y-0";
const LIGHT_TILE = `${TILE} border-kx-line bg-kx-surface kx-card-shadow`;

function SampleTag({ onDark = false }: { onDark?: boolean }) {
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
        onDark ? "border-white/15 bg-white/10 text-kx-deep-muted" : "border-kx-line bg-kx-wash text-kx-muted"
      }`}
    >
      Sample
    </span>
  );
}

function TileText({ k, onDark = false, large = false }: { k: FeatureKey; onDark?: boolean; large?: boolean }) {
  const f = feature(k);
  return (
    <div className="relative">
      <h3
        className={`font-kxd font-semibold tracking-tight ${large ? "text-2xl sm:text-[1.75rem] sm:leading-tight" : "text-xl"} ${
          onDark ? "text-kx-deep-ink" : "text-kx-head"
        }`}
      >
        {f.title}
      </h3>
      <p className={`mt-2.5 max-w-md text-[15px] leading-relaxed ${onDark ? "text-kx-deep-muted" : "text-kx-muted"}`}>{f.desc}</p>
    </div>
  );
}

/* Fixed light hexes: this tile is dark in both themes. */
const CYCLE = [
  { word: "Published", count: 12, icon: Check, hex: "#48D6A4" },
  { word: "Scheduled", count: 6, icon: Clock, hex: "#7AA5FF" },
  { word: "Drafted", count: 12, icon: PencilLine, hex: "#B09EFF" },
] as const;

const CYCLE_CELLS = CYCLE.flatMap((s) => Array.from({ length: s.count }, () => s));

function PostsVisual() {
  return (
    <div aria-hidden="true" className="relative mt-8 flex flex-1 flex-col justify-end">
      <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-4 shadow-[inset_0_1px_0_rgb(255_255_255/0.08)] backdrop-blur-sm sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-semibold text-kx-deep-ink">An example cycle</p>
          <SampleTag onDark />
        </div>
        <div className="mt-4 grid grid-cols-10 gap-1.5 sm:gap-2">
          {CYCLE_CELLS.map((s, i) => {
            const filled = s.word !== "Drafted";
            return (
              <span
                key={i}
                className="flex aspect-square items-center justify-center rounded-md sm:rounded-xl"
                style={
                  filled
                    ? { backgroundColor: s.hex, color: "#0B1226", boxShadow: `0 6px 16px -6px ${s.hex}99, inset 0 1px 0 rgb(255 255 255 / 0.35)` }
                    : { backgroundColor: `${s.hex}1F`, color: s.hex, boxShadow: `inset 0 0 0 1px ${s.hex}8C` }
                }
              >
                {/* Too small to read on a phone, so the number shows from sm up. */}
                <span className="hidden text-xs font-semibold tabular-nums sm:block lg:text-[13px]">{i + 1}</span>
              </span>
            );
          })}
        </div>
        <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 border-t border-white/10 pt-4">
          {CYCLE.map((s) => {
            const Icon = s.icon;
            return (
              <span key={s.word} className="inline-flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: s.hex }}>
                <Icon className="h-3.5 w-3.5" strokeWidth={2.75} />
                {s.word}
                <span className="tabular-nums text-kx-deep-muted">{s.count}</span>
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const FAN_FRONT = sampleImage("/home/infographic.webp");
const FAN = [
  { img: sampleImage("/home/chart.webp"), cls: "left-[-3%] top-[16%] w-[50%] -rotate-6" },
  { img: sampleImage("/home/mindmap.webp"), cls: "right-[-3%] top-[16%] w-[50%] rotate-6" },
  { img: FAN_FRONT, cls: "left-1/2 top-[1%] z-10 w-[62%] -translate-x-1/2 transition-transform duration-500 group-hover:-translate-y-1.5 motion-reduce:transition-none motion-reduce:group-hover:translate-y-0" },
] as const;

function ImagesVisual() {
  return (
    <div className="relative mt-7 flex flex-1 items-center justify-center">
      <div aria-hidden="true" className="absolute left-1/2 top-1/2 h-56 w-56 -translate-x-1/2 -translate-y-1/2 rounded-full bg-kx-cobalt/25 blur-3xl" />
      <div className="relative aspect-[3/2] w-full max-w-[500px]">
        {FAN.map(({ img, cls }) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={img.src}
            src={img.src}
            alt={img.alt}
            loading="lazy"
            className={`absolute aspect-square rounded-2xl border border-kx-line bg-kx-surface object-cover kx-float-shadow ${cls}`}
          />
        ))}
        <span
          aria-hidden="true"
          className="absolute bottom-0 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-full border border-kx-line bg-kx-surface/90 px-3 py-1 text-xs font-semibold text-kx-head backdrop-blur kx-card-shadow"
        >
          <span className="font-medium text-kx-muted">Image style</span> {FAN_FRONT.style}
        </span>
      </div>
    </div>
  );
}

const PILLARS = [
  { name: sampleDays[0].pillar, dot: "bg-kx-cobalt", bar: "w-[82%] from-kx-cobalt to-kx-violet" },
  { name: sampleDays[1].pillar, dot: "bg-kx-violet", bar: "w-[64%] from-kx-violet to-kx-cobalt" },
  { name: sampleDays[2].pillar, dot: "bg-kx-navy", bar: "w-[48%] from-kx-navy to-kx-cobalt" },
] as const;

function StrategyVisual() {
  return (
    <div aria-hidden="true" className="mt-7 flex flex-1 flex-col justify-end">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-[13px] font-semibold text-kx-head">Content pillars</p>
        <SampleTag />
      </div>
      <div className="space-y-2.5">
        {PILLARS.map((p) => (
          <div key={p.name} className="rounded-2xl border border-kx-line bg-kx-wash px-4 py-3">
            <div className="flex items-center gap-2.5">
              <span className={`h-2.5 w-2.5 flex-none rounded-full ${p.dot}`} />
              <span className="truncate text-sm font-semibold text-kx-head">{p.name}</span>
            </div>
            <div className="mt-2.5 h-1.5 rounded-full bg-kx-line">
              <div className={`h-full rounded-full bg-gradient-to-r ${p.bar}`} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const POSTING_DAYS: readonly string[] = sampleDays.map((d) => d.short);

function CalendarVisual() {
  return (
    <div aria-hidden="true" className="mt-7 flex flex-1 flex-col justify-end">
      <div className="rounded-2xl border border-kx-line bg-kx-surface/70 p-4 backdrop-blur kx-card-shadow">
        <div className="flex items-center justify-between">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold text-kx-head">
            <CalendarDays className="h-4 w-4 text-kx-cobalt" /> Posting days
          </p>
          <SampleTag />
        </div>
        <div className="mt-3 grid grid-cols-7 gap-1">
          {WEEK.map((d) => {
            const on = POSTING_DAYS.includes(d);
            return (
              <span
                key={d}
                className={`flex items-center justify-center rounded-full py-2 text-[11px] font-semibold sm:text-xs ${
                  on
                    ? "bg-kx-btn text-white shadow-[0_8px_18px_-8px_rgb(37_99_235/0.8)]"
                    : "border border-kx-line bg-kx-surface text-kx-muted"
                }`}
              >
                {d}
              </span>
            );
          })}
        </div>
        <p className="mt-4 text-[13px] font-semibold text-kx-head">Posting time</p>
        <div className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-kx-line bg-kx-surface px-3.5 py-2.5">
          <span className="flex items-center gap-2 text-sm font-semibold tabular-nums text-kx-head">
            <Clock className="h-4 w-4 text-kx-marigold" /> 9:00 AM
          </span>
          <span className="text-xs text-kx-muted">Asia/Kolkata</span>
        </div>
      </div>
    </div>
  );
}

function PublishVisual() {
  const rows = [
    { day: sampleDays[1], stage: "scheduled" as const },
    { day: sampleDays[0], stage: "published" as const },
  ];
  return (
    <div aria-hidden="true" className="mt-7 flex flex-1 flex-col justify-end">
      <div className="space-y-2.5">
        {rows.map(({ day, stage }) => (
          <div key={day.short} className="flex items-center gap-3 rounded-2xl border border-kx-line bg-kx-wash p-3">
            <span
              className={`flex h-10 w-10 flex-none items-center justify-center rounded-xl ${
                stage === "published" ? "bg-kx-leaf-tint text-kx-leaf" : "bg-kx-cobalt-tint text-kx-cobalt"
              }`}
            >
              <Linkedin className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-kx-head">{day.title}</p>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-xs tabular-nums text-kx-muted">{day.when}</span>
                <StageChip stage={stage} />
              </p>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-4 flex items-center justify-between gap-3">
        <SampleTag />
        <div className="inline-flex items-center gap-2 rounded-full bg-kx-btn px-4 py-2 text-[13px] font-semibold text-white shadow-[0_1px_0_0_rgb(255_255_255/0.25)_inset,0_10px_22px_-10px_rgb(37_99_235/0.8)]">
          <Send className="h-3.5 w-3.5" /> Publish now
        </div>
      </div>
    </div>
  );
}

function NewsletterVisual() {
  return (
    <div aria-hidden="true" className="relative w-full pb-3 lg:max-w-[560px] lg:flex-1">
      <div className="absolute -right-6 -top-6 h-44 w-44 rounded-full bg-kx-violet/20 blur-3xl" />
      <div className="absolute -bottom-4 -left-6 h-36 w-36 rounded-full bg-kx-cobalt/15 blur-3xl" />
      {/* An earlier edition peeking out underneath gives the draft some depth. */}
      <div className="absolute inset-x-5 bottom-0 top-6 rounded-2xl border border-kx-line bg-kx-wash" />
      <div className="relative rounded-2xl border border-kx-line bg-kx-surface p-4 kx-float-shadow sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <span className="flex min-w-0 items-center gap-2 text-[13px] font-semibold text-kx-muted">
            <span className="flex h-8 w-8 flex-none items-center justify-center rounded-xl bg-kx-violet-tint text-kx-violet">
              <Mail className="h-4 w-4" />
            </span>
            <span className="truncate">Newsletter edition</span>
          </span>
          <StageChip stage="drafted" className="flex-none" />
        </div>
        <p className="mt-5 text-xs font-semibold text-kx-muted">Subject</p>
        <p className="mt-1 font-kxd text-lg font-semibold leading-snug tracking-tight text-kx-head sm:text-xl">
          This week: three lessons on project handoffs
        </p>
        <div className="mt-4 space-y-2.5 border-t border-kx-line pt-4">
          <div className="h-2.5 w-full rounded-full bg-kx-line" />
          <div className="h-2.5 w-[92%] rounded-full bg-kx-line" />
          <div className="h-2.5 w-[58%] rounded-full bg-kx-line" />
        </div>
        <div className="mt-5 flex items-center justify-between gap-3">
          <SampleTag />
          <span className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-kx-line bg-kx-surface px-3.5 py-1.5 text-[13px] font-semibold text-kx-head">
              <PencilLine className="h-3.5 w-3.5" /> Edit
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-kx-btn px-3.5 py-1.5 text-[13px] font-semibold text-white">
              <Send className="h-3.5 w-3.5" /> Send
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}

export default function FeatureBento() {
  return (
    <section id="features" className={`${SECTION} bg-kx-page`}>
      <div className={WRAP}>
        <SectionHeading
          eyebrow="Features"
          title="Everything between an idea and a published post."
          lead="One place to plan, write, illustrate, schedule and publish your LinkedIn content."
        />

        <div className="mt-14 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-12">
          <Reveal className="flex md:col-span-2 lg:col-span-7">
            <article className={`${TILE} kx-deep-bg border-white/10 kx-float-shadow lg:min-h-[480px]`}>
              <div aria-hidden="true" className="absolute -right-16 -top-20 h-72 w-72 rounded-full bg-[#2563EB]/35 blur-3xl" />
              <div aria-hidden="true" className="absolute -bottom-24 -left-10 h-64 w-64 rounded-full bg-[#6D4AE8]/30 blur-3xl" />
              <TileText k="posts" onDark large />
              <PostsVisual />
            </article>
          </Reveal>

          <Reveal delay={80} className="flex md:col-span-2 lg:col-span-5">
            <article className={`${TILE} border-kx-line bg-gradient-to-br from-kx-cobalt-tint to-kx-violet-tint kx-card-shadow`}>
              <TileText k="images" />
              <ImagesVisual />
            </article>
          </Reveal>

          <Reveal className="flex lg:col-span-4">
            <article className={LIGHT_TILE}>
              <TileText k="strategy" />
              <StrategyVisual />
            </article>
          </Reveal>

          <Reveal delay={80} className="flex lg:col-span-4">
            <article className={`${LIGHT_TILE} bg-gradient-to-b from-kx-surface to-kx-wash`}>
              <TileText k="calendar" />
              <CalendarVisual />
            </article>
          </Reveal>

          <Reveal delay={160} className="flex md:col-span-2 lg:col-span-4">
            <article className={LIGHT_TILE}>
              <TileText k="publish" />
              <PublishVisual />
            </article>
          </Reveal>

          <Reveal className="flex md:col-span-2 lg:col-span-12">
            <article className={`${LIGHT_TILE} gap-8 lg:flex-row lg:items-center lg:justify-between lg:p-10`}>
              <div className="lg:max-w-md">
                <TileText k="newsletter" large />
              </div>
              <NewsletterVisual />
            </article>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
