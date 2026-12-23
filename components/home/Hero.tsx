"use client";

import { useEffect, useRef, useState } from "react";
import {
  BarChart3,
  CalendarDays,
  Check,
  Clock,
  FileText,
  Image as ImageIcon,
  LayoutDashboard,
  Lock,
  Mail,
  MousePointerClick,
  PencilLine,
  Send,
  Settings,
  Target,
  UserRound,
} from "lucide-react";
import { sampleDays } from "./content";
import { BrandLogo, FOCUS, GhostLink, LinkedInPost, PrimaryButton, StageChip, WRAP, type Stage } from "./ui";

/**
 * The hero: headline, the five stages of the autopilot, then a mock of the
 * Kruti calendar running a sample week. The visitor can pick a post to preview.
 * One short sequence plays once: 0 = Tuesday night, 1 = the now line glides,
 * 2 = it reaches Wednesday 9:00 AM and the stages move on, 3 = the toast shows.
 */
type Phase = 0 | 1 | 2 | 3;
type SampleDay = (typeof sampleDays)[number];

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const FIRST_DATE = 14;
const wednesday = sampleDays[1];
const DEFAULT_DAY = 1;
const REDUCED = "(prefers-reduced-motion: reduce)";

const SIDEBAR = [
  { label: "Dashboard", icon: LayoutDashboard },
  { label: "Posts", icon: FileText },
  { label: "Calendar", icon: CalendarDays },
  { label: "Analytics", icon: BarChart3 },
  { label: "Newsletter", icon: Mail },
  { label: "Settings", icon: Settings },
] as const;

const PIPELINE = [
  { label: "Profile", caption: "Your role and goals", icon: UserRound },
  { label: "Strategy", caption: "Topics and pillars", icon: Target },
  { label: "Posts", caption: "30 drafts a month", icon: PencilLine },
  { label: "Images", caption: "One per post", icon: ImageIcon },
  { label: "Published", caption: "On your schedule", icon: Send },
] as const;
const LAST_STEP = PIPELINE.length - 1;

/* Post days are wider than empty days, so a card has room for its image and title. */
const GRID_COLS = "grid-cols-[1.9fr_0.45fr_1.9fr_0.45fr_1.9fr_0.45fr_0.45fr]";
/* Where the now line sits across that grid (7.5fr and six 8px gaps): the gap after Tuesday, then Wednesday 9:00 AM. */
const NOW_START = "calc((100% - 48px) * 0.3133 + 11px)";
const NOW_END = "calc((100% - 48px) * 0.4083 + 16px)";

const EASE = "transition-all duration-500 ease-out motion-reduce:transition-none";
/* Stacked layers that cross-fade: the hidden one also leaves find-in-page and screen readers. */
const LAYER = "col-start-1 row-start-1 transition-[opacity,visibility] duration-300 ease-out motion-reduce:transition-none";
const LAYER_ON = "visible opacity-100";
const LAYER_OFF = "invisible opacity-0";

function clamp01(n: number) {
  return Math.min(1, Math.max(0, n));
}

function timeOf(when: string) {
  return when.split(", ")[1] ?? when;
}

/** Two chips in one grid cell, cross-faded, so a stage change never moves the layout. */
function ChipSwap({ from, to, flipped }: { from: Stage; to: Stage; flipped: boolean }) {
  return (
    <span className="inline-grid justify-items-start">
      <StageChip stage={from} className={`col-start-1 row-start-1 ${EASE} ${flipped ? "scale-90 opacity-0" : "scale-100 opacity-100"}`} />
      <StageChip stage={to} className={`col-start-1 row-start-1 ${EASE} ${flipped ? "scale-100 opacity-100" : "scale-90 opacity-0"}`} />
    </span>
  );
}

function DayChip({ short, flipped }: { short: string; flipped: boolean }) {
  if (short === "Wed") return <ChipSwap from="scheduled" to="published" flipped={flipped} />;
  if (short === "Fri") return <ChipSwap from="drafted" to="scheduled" flipped={flipped} />;
  return <StageChip stage="published" />;
}

function NowPill({ arrived }: { arrived: boolean }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-kx-marigold px-2.5 py-1 text-[11px] font-semibold tabular-nums leading-none text-kx-marigold-ink shadow-[0_6px_16px_-6px_rgb(245_165_36/0.8)]">
      <Clock className="h-3 w-3" strokeWidth={2.75} />
      {arrived ? "Now: Wed, 9:00 AM" : "Now: Tue, 11:40 PM"}
    </span>
  );
}

/** The line under the preview: where this post stands before and after the now line arrives. */
function StatusLine({ day, arrived }: { day: SampleDay; arrived: boolean }) {
  const published = (
    <>
      <Check className="h-3.5 w-3.5 flex-none" strokeWidth={3} /> Published {day.when}
    </>
  );
  let before = published;
  let after = published;
  let beforeTone = "text-kx-leaf";
  let afterTone = "text-kx-leaf";
  if (day.short === "Wed") {
    before = (
      <>
        <Clock className="h-3.5 w-3.5 flex-none" /> Publishes {day.when}
      </>
    );
    beforeTone = "text-kx-cobalt";
  } else if (day.short === "Fri") {
    before = (
      <>
        <PencilLine className="h-3.5 w-3.5 flex-none" /> Drafted
      </>
    );
    after = (
      <>
        <Clock className="h-3.5 w-3.5 flex-none" /> Scheduled {day.when}
      </>
    );
    beforeTone = "text-kx-violet";
    afterTone = "text-kx-cobalt";
  }
  return (
    <span className="inline-grid text-xs font-semibold tabular-nums">
      <span className={`flex items-center gap-1.5 ${beforeTone} ${LAYER} ${arrived ? LAYER_OFF : LAYER_ON}`} aria-hidden={arrived}>
        {before}
      </span>
      <span className={`flex items-center gap-1.5 ${afterTone} ${LAYER} ${arrived ? LAYER_ON : LAYER_OFF}`} aria-hidden={!arrived}>
        {after}
      </span>
    </span>
  );
}

/** Moving colour, a line grid and a fade into the next section. All decoration. */
function Background() {
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden="true">
      <div className="kx-aurora absolute inset-0" />
      <div className="kx-orb absolute -left-28 top-16 h-[300px] w-[300px] rounded-full bg-kx-cobalt/25 blur-3xl sm:h-[440px] sm:w-[440px]" />
      <div className="kx-orb-rev absolute -right-32 top-48 h-[320px] w-[320px] rounded-full bg-kx-violet/20 blur-3xl sm:h-[500px] sm:w-[500px]" />
      {/* Centred by its wrapper, because the drift animation owns the orb's transform. */}
      <div className="absolute inset-x-0 top-[460px] flex justify-center">
        <div className="kx-orb h-[280px] w-[340px] flex-none rounded-full bg-[#38bdf8]/20 blur-3xl sm:h-[340px] sm:w-[620px]" />
      </div>
      <div className="kx-grid-lines absolute inset-x-0 top-0 h-[820px]" />
      <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-kx-page" />
    </div>
  );
}

function LivePill() {
  return (
    <span className="kx-card-shadow inline-flex items-center gap-2.5 rounded-full border border-kx-line bg-kx-surface/80 px-3.5 py-1.5 text-[13px] font-semibold text-kx-navy backdrop-blur">
      <span className="relative flex h-2 w-2 flex-none" aria-hidden="true">
        <span className="kx-ping absolute inset-0 rounded-full bg-kx-leaf" />
        <span className="relative h-2 w-2 rounded-full bg-kx-leaf" />
      </span>
      AI content autopilot for LinkedIn
    </span>
  );
}

/**
 * Two real sample images either side of the headline, wide screens only.
 * Three nested layers each: pointer shift (set from JS), float (CSS animation), tilt.
 */
function SideCards() {
  const leftRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const left = leftRef.current;
    const right = rightRef.current;
    const section = left?.closest("section");
    if (!left || !right || !section) return;
    if (window.matchMedia(REDUCED).matches) return;
    // A mouse only: on touch there is no pointer to follow.
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;

    let raf = 0;
    let x = 0;
    let y = 0;
    const apply = () => {
      raf = 0;
      left.style.transform = `translate3d(${(-x * 10).toFixed(1)}px, ${(-y * 10).toFixed(1)}px, 0)`;
      right.style.transform = `translate3d(${(-x * 7).toFixed(1)}px, ${(-y * 7).toFixed(1)}px, 0)`;
    };
    const queue = () => {
      if (!raf) raf = window.requestAnimationFrame(apply);
    };
    const onMove = (e: MouseEvent) => {
      x = clamp01(e.clientX / window.innerWidth) * 2 - 1;
      y = clamp01(e.clientY / window.innerHeight) * 2 - 1;
      queue();
    };
    const onLeave = () => {
      x = 0;
      y = 0;
      queue();
    };
    section.addEventListener("mousemove", onMove, { passive: true });
    section.addEventListener("mouseleave", onLeave);
    return () => {
      section.removeEventListener("mousemove", onMove);
      section.removeEventListener("mouseleave", onLeave);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 hidden xl:block" aria-hidden="true">
      <div ref={leftRef} className="absolute left-2 top-10 w-[172px] transition-transform duration-300 ease-out">
        <div className="kx-float">
          <div className="kx-float-shadow -rotate-6 rounded-2xl border border-kx-line bg-kx-surface/85 p-2 backdrop-blur">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/home/flowchart.webp" alt="" loading="lazy" className="aspect-square w-full rounded-xl border border-kx-line object-cover" />
            <div className="mt-2 flex flex-col items-start gap-1 px-1 pb-1">
              <StageChip stage="drafted" />
              <span className="text-[11px] font-medium text-kx-muted">Written in your voice</span>
            </div>
          </div>
        </div>
      </div>
      <div ref={rightRef} className="absolute right-2 top-44 w-[172px] transition-transform duration-300 ease-out">
        <div className="kx-float-slow">
          <div className="kx-float-shadow rotate-6 rounded-2xl border border-kx-line bg-kx-surface/85 p-2 backdrop-blur">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/home/quote.webp" alt="" loading="lazy" className="aspect-square w-full rounded-xl border border-kx-line object-cover" />
            <div className="mt-2 flex flex-col items-start gap-1 px-1 pb-1">
              <StageChip stage="published" />
              <span className="text-[11px] font-medium tabular-nums text-kx-muted">Wed, 9:00 AM</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The whole system in one row. The stages light up in turn; it is a picture, not a control. */
function Pipeline() {
  const ref = useRef<HTMLDivElement>(null);
  // Starts fully lit: that is what shows without JavaScript and under reduced motion.
  const [active, setActive] = useState<number>(LAST_STEP);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia(REDUCED).matches) return;
    let timer = 0;
    // One extra beat on "Published" before the loop starts again.
    let tick = 0;
    const start = () => {
      if (timer) return;
      timer = window.setInterval(() => {
        tick = (tick + 1) % (PIPELINE.length + 1);
        setActive(Math.min(tick, LAST_STEP));
      }, 1400);
    };
    const stop = () => {
      if (timer) window.clearInterval(timer);
      timer = 0;
    };
    if (!("IntersectionObserver" in window)) {
      setActive(0);
      start();
      return stop;
    }
    // Only tick while the strip is on screen.
    let begun = false;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        if (!begun) {
          begun = true;
          setActive(0);
        }
        start();
      } else {
        stop();
      }
    });
    io.observe(el);
    return () => {
      io.disconnect();
      stop();
    };
  }, []);

  return (
    <div
      ref={ref}
      role="img"
      aria-label="How Kruti works: profile, strategy, posts, images, published"
      className="kx-card-shadow mx-auto max-w-3xl rounded-2xl border border-kx-line bg-kx-surface/70 px-2 py-3 backdrop-blur sm:rounded-3xl sm:px-5"
    >
      <div className="relative grid grid-cols-5" aria-hidden="true">
        {/* Track through the badge centres: first column centre to last column centre. */}
        <div className="absolute left-[10%] right-[10%] top-[17px] h-0.5 overflow-hidden rounded-full bg-kx-line sm:top-[19px]">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#2563EB] to-[#6D4AE8] transition-[width] duration-700 ease-out motion-reduce:transition-none"
            style={{ width: `${active * 25}%` }}
          />
          <div className="kx-sweep absolute top-0 h-full w-1/5 bg-gradient-to-r from-transparent via-[#38bdf8] to-transparent" />
        </div>

        {PIPELINE.map(({ label, caption, icon: Icon }, i) => {
          const on = i === active;
          const done = i < active;
          const leaf = on && i === LAST_STEP;
          return (
            <div key={label} className="relative flex min-w-0 flex-col items-center text-center">
              <span
                className={`relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-full border transition-[transform,box-shadow,background-color,border-color,color] duration-500 ease-out motion-reduce:transition-none sm:h-10 sm:w-10 ${
                  leaf
                    ? "scale-110 border-transparent bg-kx-leaf text-kx-page shadow-[0_0_0_4px_rgb(16_185_129/0.16),0_10px_22px_-8px_rgb(16_185_129/0.75)]"
                    : on
                      ? "scale-110 border-transparent bg-kx-cobalt-tint text-white shadow-[0_0_0_4px_rgb(37_99_235/0.14),0_10px_22px_-8px_rgb(37_99_235/0.75)]"
                      : done
                        ? "border-transparent bg-kx-cobalt-tint text-kx-cobalt"
                        : "border-kx-line bg-kx-wash text-kx-muted"
                }`}
              >
                {/* The gradient fades in as its own layer: a background image cannot transition. */}
                <span
                  className={`absolute inset-0 bg-gradient-to-br from-[#2563EB] to-[#6D4AE8] transition-opacity duration-500 motion-reduce:transition-none ${
                    on && !leaf ? "opacity-100" : "opacity-0"
                  }`}
                />
                <Icon className="relative h-4 w-4 sm:h-[18px] sm:w-[18px]" strokeWidth={2.25} />
              </span>
              <span
                className={`mt-1.5 block w-full truncate text-[11px] font-semibold leading-4 transition-colors duration-500 motion-reduce:transition-none sm:text-[13px] ${
                  on || done ? "text-kx-head" : "text-kx-muted"
                }`}
              >
                {label}
              </span>
              <span className="hidden w-full truncate text-[11px] leading-4 text-kx-muted sm:block">{caption}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Cobalt outline on the chosen post. Its own layer, so it does not fight the card's shadow or border. */
function SelectedRing({ on }: { on: boolean }) {
  return (
    <span
      className={`pointer-events-none absolute -inset-px rounded-2xl border-2 border-kx-cobalt transition-opacity duration-300 motion-reduce:transition-none ${
        on ? "opacity-100" : "opacity-0"
      }`}
      aria-hidden="true"
    />
  );
}

function ProductWindow() {
  const stageRef = useRef<HTMLDivElement>(null);
  const tiltRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<Phase>(0);
  const [selected, setSelected] = useState<number>(DEFAULT_DAY);

  // The once-only sequence.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    if (window.matchMedia(REDUCED).matches) {
      setPhase(3);
      return;
    }
    const timers: number[] = [];
    const play = () => {
      timers.push(window.setTimeout(() => setPhase(1), 600));
      timers.push(window.setTimeout(() => setPhase(2), 2200));
      timers.push(window.setTimeout(() => setPhase(3), 2900));
    };
    if (!("IntersectionObserver" in window)) {
      play();
      return () => timers.forEach((t) => window.clearTimeout(t));
    }
    // Wait until the window is on screen, or a phone visitor would miss the whole sequence.
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          play();
        }
      },
      { threshold: 0.2 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  // The window leans back and flattens as it scrolls up the screen (tablet and wider).
  useEffect(() => {
    const stage = stageRef.current;
    const tilt = tiltRef.current;
    if (!stage || !tilt) return;
    if (window.matchMedia(REDUCED).matches) return;
    const wide = window.matchMedia("(min-width: 768px)");
    let raf = 0;
    const apply = () => {
      raf = 0;
      if (!wide.matches) {
        tilt.style.transform = "none";
        return;
      }
      const vh = window.innerHeight;
      // Measured on the untilted parent, so the tilt does not feed back into its own input.
      const top = stage.getBoundingClientRect().top;
      const rest = 1 - clamp01((vh * 0.8 - top) / (vh * 0.45));
      tilt.style.transform =
        rest < 0.004 ? "none" : `rotateX(${(rest * 13).toFixed(2)}deg) scale(${(1 - rest * 0.05).toFixed(4)})`;
    };
    const queue = () => {
      if (!raf) raf = window.requestAnimationFrame(apply);
    };
    apply();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    return () => {
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);

  const gliding = phase >= 1;
  const arrived = phase >= 2;
  const today = arrived ? "Wed" : "Tue";
  const picked = sampleDays[selected] ?? wednesday;
  const pickedIsLive = picked.short === "Mon" || (picked.short === "Wed" && arrived);

  return (
    <div className="relative mt-16 md:mt-8">
      {/* A short line from the pipeline into the window, so the two read as one system. */}
      <div
        className="pointer-events-none absolute -top-8 left-1/2 hidden h-8 w-px -translate-x-1/2 bg-gradient-to-b from-transparent via-kx-cobalt/50 to-kx-violet/60 md:block"
        aria-hidden="true"
      />
      <p className="sr-only">
        Illustration of the Kruti calendar with a sample week: three posts, each with its own image, set for Monday,
        Wednesday and Friday at 9:00 AM. Monday is published, Wednesday publishes on LinkedIn at 9:00 AM and Friday
        is scheduled next. Choose a post to preview it.
      </p>

      <div ref={stageRef} className="relative mx-auto max-w-[1120px] [perspective:1600px]">
        {/* Starts tilted in CSS so there is no jump when the script takes over; the script then sets the angle. */}
        <div
          ref={tiltRef}
          className="relative isolate origin-top transition-transform duration-200 ease-out md:motion-safe:[transform:rotateX(13deg)_scale(0.95)]"
        >
          {/* Glow behind the window */}
          <div className="pointer-events-none absolute -inset-x-6 -top-10 bottom-0 -z-10" aria-hidden="true">
            <div className="absolute left-[8%] top-0 h-[60%] w-[46%] rounded-full bg-kx-cobalt/25 blur-3xl" />
            <div className="absolute bottom-[4%] right-[6%] h-[60%] w-[44%] rounded-full bg-kx-violet/25 blur-3xl" />
          </div>

          {/* Frame: a static gradient hairline, with a light travelling round it on top. */}
          <div className="kx-float-shadow relative overflow-hidden rounded-[28px] bg-gradient-to-br from-kx-cobalt/45 via-kx-line to-kx-violet/45 p-px">
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
              <div className="kx-beam aspect-square w-[320%] flex-none opacity-80 md:w-[170%]" />
            </div>
            <div className="relative overflow-hidden rounded-[27px] bg-kx-surface shadow-[inset_0_1px_0_0_rgb(255_255_255/0.12)]">
              {/* Window bar */}
              <div className="relative flex h-11 items-center border-b border-kx-line bg-kx-wash/70 px-4" aria-hidden="true">
                <div className="flex gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-kx-line" />
                  <span className="h-2.5 w-2.5 rounded-full bg-kx-line" />
                  <span className="h-2.5 w-2.5 rounded-full bg-kx-line" />
                </div>
                <span className="absolute left-1/2 top-1/2 inline-flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 rounded-full border border-kx-line bg-kx-surface px-3.5 py-1 text-xs font-medium text-kx-muted">
                  <Lock className="h-3 w-3" />
                  kruti.io/calendar
                </span>
              </div>

              <div className="flex">
                {/* Sidebar */}
                <div className="hidden w-[168px] flex-none flex-col border-r border-kx-line bg-kx-wash/50 p-3 lg:flex" aria-hidden="true">
                  <div className="px-2 pb-4 pt-2">
                    <BrandLogo className="h-7" />
                  </div>
                  <div className="space-y-1">
                    {SIDEBAR.map(({ label, icon: Icon }) => {
                      const active = label === "Calendar";
                      return (
                        <div
                          key={label}
                          className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium ${
                            active ? "bg-kx-cobalt-tint font-semibold text-kx-cobalt" : "text-kx-muted"
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                          {label}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Main area */}
                <div
                  role="group"
                  aria-label="Sample week: choose a post to preview"
                  className="flex min-w-0 flex-1 flex-col p-4 sm:p-6 lg:pb-10"
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <p className="font-kxd text-xl font-semibold tracking-tight text-kx-head">This week</p>
                      <span className="rounded-full border border-kx-line px-2 py-0.5 text-[11px] font-medium text-kx-muted">
                        Sample week
                      </span>
                      <span className="hidden items-center gap-1.5 text-[11px] font-medium text-kx-muted xl:inline-flex">
                        <MousePointerClick className="h-3.5 w-3.5 text-kx-cobalt" aria-hidden="true" />
                        Click a post to preview it
                      </span>
                    </div>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-kx-cobalt-tint px-3 py-1.5 text-xs font-semibold tabular-nums text-kx-cobalt">
                      <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                      Mon / Wed / Fri at 9:00 AM
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] font-medium text-kx-muted md:hidden">Tap a post to read how it starts</p>

                  {/* Tablet and up: week grid */}
                  <div className="relative mt-5 hidden flex-1 flex-col pb-3 md:flex">
                    <div
                      className="pointer-events-none absolute bottom-0 top-[54px] z-[5] w-0.5 rounded-full bg-kx-marigold transition-[left] duration-[1500ms] ease-in-out motion-reduce:transition-none"
                      style={{ left: gliding ? NOW_END : NOW_START }}
                      aria-hidden="true"
                    >
                      <span className="absolute left-1/2 top-0 -translate-x-1/2">
                        <NowPill arrived={arrived} />
                      </span>
                    </div>

                    <div className={`relative grid flex-1 gap-2 ${GRID_COLS}`}>
                      {WEEK.map((short, i) => {
                        const index = sampleDays.findIndex((d) => d.short === short);
                        const post = index >= 0 ? sampleDays[index] : undefined;
                        const isToday = short === today;
                        const live = short === "Wed" && arrived;
                        const isPicked = index === selected;
                        return (
                          <div key={short} className="flex min-w-0 flex-col">
                            <div className="flex flex-col items-center gap-0.5" aria-hidden="true">
                              <span className={`text-[11px] font-medium leading-4 ${isToday ? "text-kx-head" : "text-kx-muted"}`}>
                                {short}
                              </span>
                              <span
                                className={`flex h-7 w-7 items-center justify-center rounded-full text-[13px] font-semibold tabular-nums transition-colors duration-500 motion-reduce:transition-none ${
                                  isToday ? "bg-kx-marigold text-kx-marigold-ink" : "text-kx-head"
                                }`}
                              >
                                {FIRST_DATE + i}
                              </span>
                            </div>
                            {post ? (
                              <button
                                type="button"
                                onClick={() => setSelected(index)}
                                aria-pressed={isPicked}
                                className={`kx-card-shadow relative z-10 mt-11 flex flex-1 cursor-pointer flex-col rounded-2xl border bg-kx-surface p-2 text-left transition-[border-color,transform] duration-300 hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${FOCUS} ${
                                  live ? "border-kx-leaf/60" : "border-kx-line"
                                }`}
                              >
                                <SelectedRing on={isPicked} />
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={post.image}
                                  alt=""
                                  loading="lazy"
                                  className="aspect-square w-full rounded-xl border border-kx-line object-cover"
                                />
                                <span className="mt-2.5 line-clamp-2 px-1 text-[13px] font-semibold leading-snug text-kx-head">
                                  {post.title}
                                </span>
                                <span className="mt-1.5 block px-1 text-[11px] font-medium tabular-nums text-kx-muted">
                                  {timeOf(post.when)}
                                </span>
                                <span className="mt-2 block px-1 pb-1">
                                  <DayChip short={short} flipped={arrived} />
                                </span>
                              </button>
                            ) : (
                              <div className="mt-11 flex flex-1 items-center justify-center rounded-2xl bg-kx-wash" aria-hidden="true">
                                <span className="h-0.5 w-3 rounded-full bg-kx-line" />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Tablet and up: the chosen post (until the side panel appears), then what the week is built from */}
                  <div className="mt-4 hidden grid-cols-2 gap-3 md:grid">
                    <div className="grid min-w-0 rounded-2xl border border-kx-line bg-kx-wash/60 p-4 xl:hidden">
                      {sampleDays.map((d, i) => (
                        <div
                          key={d.short}
                          className={`min-w-0 ${LAYER} ${i === selected ? LAYER_ON : LAYER_OFF}`}
                          aria-hidden={i !== selected}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-[11px] font-medium text-kx-muted">
                              {d.day} · {d.pillar}
                            </p>
                            <DayChip short={d.short} flipped={arrived} />
                          </div>
                          <p className="mt-2 line-clamp-1 text-xs font-semibold text-kx-head">{d.title}</p>
                          <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-kx-ink">{d.post[0]}</p>
                        </div>
                      ))}
                    </div>
                    <div className="hidden min-w-0 rounded-2xl border border-kx-line bg-kx-wash/60 p-4 xl:block" aria-hidden="true">
                      <p className="text-xs font-semibold text-kx-head">Content pillars</p>
                      <p className="text-[11px] text-kx-muted">From your strategy</p>
                      <div className="mt-3 space-y-1.5">
                        {sampleDays.map((d, i) => (
                          <p key={d.pillar} className="flex items-center gap-2 text-xs font-medium text-kx-ink">
                            <span
                              className={`h-1.5 w-1.5 flex-none rounded-full transition-colors duration-300 motion-reduce:transition-none ${
                                i === selected ? "bg-kx-cobalt" : "bg-kx-line"
                              }`}
                            />
                            <span className="truncate">{d.pillar}</span>
                          </p>
                        ))}
                      </div>
                    </div>
                    <div className="min-w-0 rounded-2xl border border-kx-line bg-kx-wash/60 p-4" aria-hidden="true">
                      <p className="text-xs font-semibold text-kx-head">Images this week</p>
                      <p className="text-[11px] text-kx-muted">One made for each post</p>
                      <div className="mt-3 flex gap-2.5">
                        {sampleDays.map((d, i) => (
                          <div key={d.image} className="min-w-0 flex-1">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={d.image}
                              alt=""
                              loading="lazy"
                              className={`aspect-square w-full rounded-lg border object-cover transition-colors duration-300 motion-reduce:transition-none ${
                                i === selected ? "border-kx-cobalt" : "border-kx-line"
                              }`}
                            />
                            <p className="mt-1 truncate text-[11px] font-medium text-kx-muted">{d.imageStyle}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Phones: the same week as an agenda */}
                  <div className="mt-3 space-y-2 md:hidden">
                    {WEEK.map((short, i) => {
                      const index = sampleDays.findIndex((d) => d.short === short);
                      const post = index >= 0 ? sampleDays[index] : undefined;
                      const isToday = short === today;
                      const isPicked = index === selected;
                      return (
                        <div key={short}>
                          {short === "Wed" && (
                            <div className="mb-2 flex items-center gap-2" aria-hidden="true">
                              <NowPill arrived={arrived} />
                              <span className="h-0.5 flex-1 rounded-full bg-kx-marigold" />
                            </div>
                          )}
                          <div className="flex items-start gap-3">
                            <div className={`flex w-10 flex-none flex-col items-center ${post ? "pt-3" : ""}`} aria-hidden="true">
                              <span className="text-[11px] font-medium leading-4 text-kx-muted">{short}</span>
                              <span
                                className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums transition-colors duration-500 motion-reduce:transition-none ${
                                  isToday ? "bg-kx-marigold text-kx-marigold-ink" : "text-kx-head"
                                }`}
                              >
                                {FIRST_DATE + i}
                              </span>
                            </div>
                            {post ? (
                              <div
                                className={`kx-card-shadow relative min-w-0 flex-1 rounded-2xl border bg-kx-surface transition-colors duration-500 motion-reduce:transition-none ${
                                  short === "Wed" && arrived ? "border-kx-leaf/60" : "border-kx-line"
                                }`}
                              >
                                <SelectedRing on={isPicked} />
                                <button
                                  type="button"
                                  onClick={() => setSelected(index)}
                                  aria-pressed={isPicked}
                                  className={`relative flex w-full items-center gap-3 rounded-2xl p-2.5 text-left ${FOCUS}`}
                                >
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={post.image}
                                    alt=""
                                    loading="lazy"
                                    className="h-14 w-14 flex-none rounded-xl border border-kx-line object-cover sm:h-20 sm:w-20"
                                  />
                                  <span className="block min-w-0 flex-1">
                                    <span className="line-clamp-2 text-[13px] font-semibold leading-snug text-kx-head">{post.title}</span>
                                    <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                                      <span className="text-[11px] font-medium tabular-nums text-kx-muted">{timeOf(post.when)}</span>
                                      <DayChip short={short} flipped={arrived} />
                                    </span>
                                  </span>
                                </button>
                                {/* Opens under the chosen row. Grid rows animate to the text's own height. */}
                                <div
                                  className={`grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none ${
                                    isPicked ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
                                  }`}
                                  aria-hidden={!isPicked}
                                >
                                  <div className="min-h-0 overflow-hidden">
                                    {/* Padding sits outside the clamped text, or a third line shows through it. */}
                                    <div className="border-t border-kx-line px-3 py-2.5">
                                      <p className="line-clamp-2 text-xs leading-relaxed text-kx-ink">{post.post[0]}</p>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <div
                                className="flex h-8 min-w-0 flex-1 items-center self-center rounded-xl bg-kx-wash px-3 text-[11px] font-medium text-kx-muted"
                                aria-hidden="true"
                              >
                                No post
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Preview of the chosen post */}
                <div className="hidden w-[292px] flex-none flex-col border-l border-kx-line bg-kx-wash/50 p-5 pb-10 xl:flex">
                  {/* All three are stacked in one cell, so the panel keeps the tallest height and nothing jumps. */}
                  <div className="grid">
                    {sampleDays.map((d, i) => (
                      <div key={d.short} className={`min-w-0 ${LAYER} ${i === selected ? LAYER_ON : LAYER_OFF}`} aria-hidden={i !== selected}>
                        <div className="flex items-center justify-between">
                          <span className="font-kxd text-[15px] font-semibold tracking-tight text-kx-head">{d.day}&apos;s post</span>
                          <span className="text-[11px] font-medium text-kx-muted">Sample</span>
                        </div>
                        {/* Opening line only, so the three-line clamp cuts cleanly; the action row drops its words to fit this width. */}
                        <LinkedInPost
                          clamp
                          lines={d.post.slice(0, 1)}
                          image={d.image}
                          imageAlt=""
                          className="kx-card-shadow mt-3 [&>div:last-child>span>span]:hidden"
                        />
                        <div className="mt-4 flex items-center">
                          <StatusLine day={d} arrived={arrived} />
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2" aria-hidden="true">
                    <div className="flex items-center justify-center gap-1.5 rounded-xl border border-kx-line bg-kx-surface py-2 text-xs font-semibold text-kx-head">
                      <PencilLine className="h-3.5 w-3.5" /> Edit
                    </div>
                    <div
                      className={`flex items-center justify-center gap-1.5 rounded-xl bg-kx-btn py-2 text-xs font-semibold text-white ${EASE} ${
                        pickedIsLive ? "opacity-40" : "opacity-100"
                      }`}
                    >
                      <Send className="h-3.5 w-3.5" /> Publish now
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Toast: sits on the window's top edge so it never covers the calendar */}
          <div
            className={`kx-float-shadow pointer-events-none absolute -top-11 right-4 flex items-center gap-2.5 rounded-2xl border border-kx-line bg-kx-surface/85 py-2.5 pl-2.5 pr-4 backdrop-blur transition-[opacity,transform] duration-500 ease-out motion-reduce:transition-none sm:right-8 md:-top-5 ${
              phase >= 3 ? "translate-y-0 opacity-100" : "-translate-y-3 opacity-0"
            }`}
            aria-hidden="true"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-kx-leaf-tint text-kx-leaf">
              <Check className="h-4 w-4" strokeWidth={3} />
            </span>
            <span className="text-left">
              <span className="block text-[13px] font-semibold leading-tight text-kx-head">Published on LinkedIn</span>
              <span className="block text-[11px] font-medium tabular-nums text-kx-muted">{wednesday.when}</span>
            </span>
          </div>

          {/* Floating cards, large screens only */}
          <div
            className="kx-float kx-float-shadow pointer-events-none absolute -left-8 bottom-10 hidden w-[196px] rounded-2xl border border-kx-line bg-kx-surface/85 p-4 backdrop-blur lg:block xl:-left-14"
            aria-hidden="true"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-kx-muted">This cycle</span>
              <span className="rounded-full border border-kx-line px-1.5 py-0.5 text-[10px] font-medium text-kx-muted">Sample</span>
            </div>
            <p className="mt-1 font-kxd text-lg font-semibold tracking-tight text-kx-head tabular-nums">12 of 30 posts</p>
            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-kx-cobalt/15">
              <div className="h-full w-[40%] rounded-full bg-gradient-to-r from-kx-cobalt to-kx-violet" />
            </div>
          </div>

          <div
            className="kx-float-slow kx-float-shadow pointer-events-none absolute -bottom-12 right-10 hidden min-w-[218px] items-center gap-3 rounded-2xl border border-kx-line bg-kx-surface/85 p-3 pr-5 backdrop-blur lg:flex xl:right-[340px]"
            aria-hidden="true"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={picked.image}
              alt=""
              loading="lazy"
              className="h-14 w-14 flex-none rounded-xl border border-kx-line object-cover"
            />
            <span className="text-left">
              <span className="block text-[11px] font-medium text-kx-muted">Image style</span>
              <span className="block font-kxd text-[15px] font-semibold tracking-tight text-kx-head">{picked.imageStyle}</span>
              <span className="block text-[11px] text-kx-muted">Picked to fit the post</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Entrance for the first screen: the CSS fade-up keyframe, so the headline and
 * the sign-in button never wait for JavaScript (Reveal is for sections further down).
 */
function Rise({ children, delay = 0, className = "" }: { children: React.ReactNode; delay?: number; className?: string }) {
  return (
    <div style={{ animationDelay: `${delay}ms` }} className={`motion-safe:animate-fade-up ${className}`}>
      {children}
    </div>
  );
}

export default function Hero({ onStart }: { onStart: () => void }) {
  return (
    <section id="overview" className="relative overflow-hidden pb-24 pt-32 sm:pb-32 sm:pt-36 xl:pt-28">
      <Background />

      <div className={`${WRAP} relative`}>
        <SideCards />

        <div className="relative mx-auto flex max-w-4xl flex-col items-center text-center">
          <Rise>
            <LivePill />
          </Rise>
          <Rise delay={80}>
            <h1 className="mt-5 text-balance font-kxd text-[2.5rem] font-semibold leading-[1.02] tracking-[-0.04em] text-kx-head min-[390px]:text-[2.75rem] sm:text-6xl lg:text-7xl xl:mt-4">
              Your LinkedIn week,
              <br />
              <span className="kx-gradient-flow inline-block pb-[0.12em]">already handled.</span>
            </h1>
          </Rise>
          <Rise delay={160}>
            <p className="mx-auto mt-4 max-w-2xl text-lg leading-relaxed text-kx-muted sm:text-xl">
              Kruti learns your role and goals, plans your content, writes 30 posts a month in your voice, makes the images and
              publishes on the days you choose.
            </p>
          </Rise>
          <Rise delay={240} className="w-full">
            <div className="mt-6 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
              <PrimaryButton onClick={onStart} />
              <GhostLink href="#sample">See a sample week</GhostLink>
            </div>
            <ul className="mt-4 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm font-medium text-kx-muted">
              {["7 days free", "No credit card needed", "Cancel anytime"].map((item) => (
                <li key={item} className="flex items-center gap-1.5">
                  <Check className="h-4 w-4 text-kx-leaf" strokeWidth={3} aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
          </Rise>
        </div>

        <Rise delay={320} className="relative mt-7 md:mt-6">
          <Pipeline />
        </Rise>

        {/* No entrance animation: its top edge shows above the fold and must be there on first paint. */}
        <ProductWindow />
      </div>
    </section>
  );
}
