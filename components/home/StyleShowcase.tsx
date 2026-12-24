"use client";

import { useRef, useState } from "react";
import { CalendarClock, Compass, Image as ImageIcon, LayoutList, Pause, Play } from "lucide-react";
import { sampleDays, sampleImages } from "./content";
import { CARD, FOCUS, LinkedInPost, Reveal, SECTION, SectionHeading, StageChip, WRAP } from "./ui";

/** "Mon, 9:00 AM" -> "9:00 AM": the tab tile shows the day and the time on separate lines. */
const timeOf = (when: string) => when.split(", ")[1] ?? when;

/** One sample week: pick a day on the left, see the post that would go out on the right. */
export function SampleWeek() {
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const day = sampleDays[active];

  const move = (to: number) => {
    const next = (to + sampleDays.length) % sampleDays.length;
    setActive(next);
    tabs.current[next]?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, i: number) => {
    if (e.key === "ArrowDown" || e.key === "ArrowRight") move(i + 1);
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft") move(i - 1);
    else if (e.key === "Home") move(0);
    else if (e.key === "End") move(sampleDays.length - 1);
    else return;
    e.preventDefault();
  };

  const details = [
    { label: "Topic pillar", value: day.pillar, icon: Compass },
    { label: "Format", value: day.format, icon: LayoutList },
    { label: "Image style", value: day.imageStyle, icon: ImageIcon },
    { label: "Publishes", value: day.when, icon: CalendarClock },
  ];

  return (
    // overflow-hidden: the glow behind the post reaches past the page gutter and would add a sideways scroll.
    <section id="sample" className={`${SECTION} overflow-hidden bg-kx-page`}>
      <div className={WRAP}>
        <SectionHeading
          align="left"
          eyebrow="A sample week"
          title="See what a week looks like."
          lead="Your goals and writing style shape what Kruti suggests. This is a sample week for a project manager who shares practical lessons in a direct, conversational tone."
        />

        <div className="mt-12 grid items-start gap-12 lg:mt-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,480px)] lg:gap-16">
          <Reveal>
            <div role="tablist" aria-label="Sample week" aria-orientation="vertical" className="flex flex-col gap-3">
              {sampleDays.map((d, i) => {
                const on = i === active;
                return (
                  <button
                    key={d.day}
                    ref={(el) => {
                      tabs.current[i] = el;
                    }}
                    type="button"
                    role="tab"
                    id={`sample-tab-${d.short}`}
                    aria-selected={on}
                    aria-controls={`sample-panel-${d.short}`}
                    tabIndex={on ? 0 : -1}
                    onClick={() => setActive(i)}
                    onKeyDown={(e) => onKeyDown(e, i)}
                    className={`group relative flex w-full items-center gap-4 overflow-hidden rounded-2xl border p-4 text-left transition-all duration-200 sm:gap-5 sm:p-5 ${FOCUS} ${
                      on
                        ? "border-kx-cobalt/40 bg-kx-cobalt-tint ring-1 ring-kx-cobalt/40 kx-card-shadow"
                        : "border-kx-line bg-kx-surface hover:-translate-y-0.5 hover:border-kx-cobalt/40"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-kx-cobalt to-kx-violet transition-opacity duration-200 ${on ? "opacity-100" : "opacity-0"}`}
                    />
                    <span
                      className={`flex h-14 w-16 flex-none flex-col items-center justify-center rounded-xl text-sm font-semibold transition-colors ${
                        on ? "bg-gradient-to-br from-[#2563EB] to-[#6D4AE8] text-white" : "bg-kx-wash text-kx-navy"
                      }`}
                    >
                      {d.short}
                      <span className={`text-[11px] font-medium tabular-nums ${on ? "text-white/85" : "text-kx-muted"}`}>{timeOf(d.when)}</span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold text-kx-muted">
                        {d.day}
                        <span className="sm:hidden">, {d.format}</span>
                      </span>
                      <span className="mt-0.5 block font-kxd text-[17px] font-semibold leading-snug tracking-tight text-kx-head sm:text-lg">
                        {d.title}
                      </span>
                    </span>
                    <span className="hidden flex-none rounded-full border border-kx-line bg-kx-surface px-3 py-1 text-xs font-semibold text-kx-navy sm:inline-flex">
                      {d.format}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className={`${CARD} mt-5 p-5 sm:p-6`}>
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-kxd text-base font-semibold tracking-tight text-kx-head">{day.day} at a glance</h3>
                <StageChip stage="scheduled" />
              </div>
              <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-4 min-[420px]:grid-cols-2">
                {details.map(({ label, value, icon: Icon }) => (
                  <div key={label} className="flex items-start gap-3">
                    <span className="flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-kx-cobalt-tint text-kx-cobalt" aria-hidden="true">
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <dt className="text-[13px] text-kx-muted">{label}</dt>
                      <dd className="text-[15px] font-semibold tabular-nums text-kx-ink">{value}</dd>
                    </div>
                  </div>
                ))}
              </dl>
            </div>
          </Reveal>

          <Reveal delay={120} className="mx-auto w-full max-w-[440px] lg:mx-0 lg:justify-self-end">
            <div className="relative">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -inset-6 rounded-[40px] bg-gradient-to-br from-kx-cobalt/25 via-kx-violet/20 to-transparent blur-3xl sm:-inset-10"
              />
              {/* All three posts share one grid cell: the cell is as tall as the longest post, so switching days cross-fades without a layout jump. */}
              <div className="relative grid">
                {sampleDays.map((d, i) => {
                  const on = i === active;
                  return (
                    <div
                      key={d.day}
                      role="tabpanel"
                      id={`sample-panel-${d.short}`}
                      aria-labelledby={`sample-tab-${d.short}`}
                      aria-hidden={!on}
                      className={`col-start-1 row-start-1 transition-[opacity,transform] duration-300 ease-out motion-reduce:transition-none ${
                        on ? "z-10 translate-y-0 opacity-100" : "pointer-events-none translate-y-2 opacity-0"
                      }`}
                    >
                      <LinkedInPost
                        lines={d.post}
                        image={d.image}
                        imageAlt={`${d.imageStyle} image made for the ${d.day} sample post`}
                        className="kx-float-shadow"
                      />
                    </div>
                  );
                })}
                <span className="absolute right-3 top-3 z-20 rounded-full border border-kx-line bg-kx-surface/80 px-2.5 py-1 text-[11px] font-semibold text-kx-muted backdrop-blur">
                  Sample
                </span>
                {/* Repeats the "Publishes" value beside the post, so it is hidden from assistive tech. Phones have no room for the overhang. */}
                <div
                  aria-hidden="true"
                  className="kx-float-shadow absolute -bottom-6 -left-6 z-20 hidden items-center gap-3 rounded-2xl border border-kx-line bg-kx-surface/90 py-2.5 pl-2.5 pr-4 backdrop-blur-md sm:flex"
                >
                  <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-gradient-to-br from-[#2563EB] to-[#6D4AE8] text-white">
                    <CalendarClock className="h-5 w-5" />
                  </span>
                  <span>
                    <span className="block text-xs font-medium text-kx-muted">Publishes</span>
                    <span className="block text-sm font-semibold tabular-nums text-kx-head">{day.when}</span>
                  </span>
                </div>
              </div>
            </div>
            <p className="relative mt-6 text-sm leading-relaxed text-kx-muted sm:mt-12">
              Sample content. Your posts are written from your own profile, and you can edit every one before it goes out.
            </p>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

type Sample = (typeof sampleImages)[number];

const MORE_STYLES = ["Photo", "Comic strip", "Isometric", "Handwritten sketch", "Carousel", "Timeline", "Code snippet"];

function GalleryItem({ item, hidden = false }: { item: Sample; hidden?: boolean }) {
  return (
    // Spacing is a margin, not a flex gap, so one set is exactly 50% of the track and the loop is seamless.
    <figure
      aria-hidden={hidden || undefined}
      className={`relative mr-4 w-[240px] flex-none overflow-hidden rounded-2xl border border-white/10 bg-white/5 shadow-[0_20px_40px_-20px_rgb(0_0_0/0.8)] sm:mr-6 sm:w-[290px] ${
        hidden ? "motion-reduce:hidden" : ""
      }`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={item.src} alt={hidden ? "" : item.alt} loading="lazy" decoding="async" className="aspect-square w-full object-cover" />
      {/* Scrim under the caption and a hairline highlight on the top edge, so the tile reads as a lit card on the dark band. */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#080D21]/55 to-transparent" />
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-inset ring-white/10" />
      <figcaption className="absolute bottom-3 left-3 rounded-full border border-white/20 bg-[#080D21]/75 px-3 py-1 text-xs font-semibold text-white backdrop-blur-md">
        {item.style}
      </figcaption>
    </figure>
  );
}

function GalleryRow({ items, reverse = false, paused }: { items: readonly Sample[]; reverse?: boolean; paused: boolean }) {
  return (
    // Clipped sideways only (overflow-x-clip leaves y visible), so the tile shadows are not cut off between the rows.
    <div className="overflow-x-clip py-3 motion-reduce:overflow-x-auto">
      <div
        style={paused ? { animationPlayState: "paused" } : undefined}
        className={`flex w-max hover:[animation-play-state:paused] ${reverse ? "kx-marquee-rev" : "kx-marquee"}`}
      >
        {items.map((item) => (
          <GalleryItem key={item.src} item={item} />
        ))}
        {items.map((item) => (
          <GalleryItem key={`${item.src}-copy`} item={item} hidden />
        ))}
      </div>
    </div>
  );
}

/** Dark band: the real renderer output, moving past in two rows. */
export function StyleShowcase() {
  // Both rows carry all eight images (the second starts halfway) so one set is wider than any normal screen.
  const rowTwo = [...sampleImages.slice(4), ...sampleImages.slice(0, 4)];
  const fade = "linear-gradient(to right, transparent, black 8%, black 92%, transparent)";
  const [paused, setPaused] = useState(false);

  return (
    <section id="styles" className="kx-deep-bg scroll-mt-24 overflow-hidden py-20 text-kx-deep-ink sm:py-28">
      <div className={WRAP}>
        <SectionHeading
          onDark
          eyebrow="Image styles"
          title="An image made for each post."
          lead="Kruti picks a style that fits what the post says, or builds a carousel. These samples were drawn by Kruti's own image renderer. The figures in them are illustrative, not real data."
        />
      </div>

      <Reveal delay={80} className="relative mx-auto mt-12 max-w-[2200px] sm:mt-16">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-1/2 h-72 w-[70%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#2563EB]/25 blur-3xl"
        />
        <div className="relative py-4" style={{ maskImage: fade, WebkitMaskImage: fade }}>
          <GalleryRow items={sampleImages} paused={paused} />
          <GalleryRow items={rowTwo} reverse paused={paused} />
        </div>
      </Reveal>

      <div className={WRAP}>
        <Reveal delay={160} className="mt-10 text-center sm:mt-14">
          <ul aria-label="More image styles" className="mx-auto flex max-w-3xl flex-wrap justify-center gap-2.5">
            {MORE_STYLES.map((name) => (
              <li
                key={name}
                className="rounded-full border border-white/15 bg-white/[0.07] px-4 py-1.5 text-sm font-medium text-kx-deep-ink backdrop-blur-sm"
              >
                {name}
              </li>
            ))}
          </ul>
          <p className="mt-5 text-sm text-kx-deep-muted">16+ styles in all.</p>
          {/* Moving content needs a real way to stop it (hover alone does not work on touch or keyboard). Nothing moves under reduced motion, so the button goes too. */}
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className={`mt-6 inline-flex items-center gap-2 rounded-full border border-white/20 px-4 py-2 text-sm font-semibold text-kx-deep-ink transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:hidden`}
          >
            {paused ? <Play className="h-4 w-4" aria-hidden="true" /> : <Pause className="h-4 w-4" aria-hidden="true" />}
            {paused ? "Play gallery" : "Pause gallery"}
          </button>
        </Reveal>
      </div>
    </section>
  );
}
