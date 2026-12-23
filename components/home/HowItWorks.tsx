import { ArrowDown, ArrowRight, Linkedin, Sparkles } from "lucide-react";
import { sampleDays, steps } from "./content";
import { CARD, Reveal, SECTION, SectionHeading, StageChip, WRAP, type Stage } from "./ui";

/** Small "this is not a real account" tag, once per mock-up. */
function SampleTag() {
  return (
    <span className="rounded-full border border-kx-line bg-kx-surface px-2 py-0.5 text-[11px] font-medium text-kx-muted">
      Sample
    </span>
  );
}

/** Shared frame of the three step visuals: soft panel with a glow behind the mock-up. */
function VisualFrame({ glow, children }: { glow: string; children: React.ReactNode }) {
  return (
    <div
      aria-hidden="true"
      className="relative flex min-h-[236px] flex-1 flex-col justify-center overflow-hidden rounded-2xl border border-kx-line bg-kx-wash p-4 sm:p-5"
    >
      <div className="kx-dots pointer-events-none absolute inset-0" />
      <div className={`pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full blur-3xl ${glow}`} />
      <div className="pointer-events-none absolute -bottom-14 -left-10 h-36 w-36 rounded-full bg-kx-cobalt/10 blur-3xl" />
      <div className="relative">{children}</div>
    </div>
  );
}

const BRIEF_ROWS = [
  { label: "Profile", value: "Project manager, 8 years" },
  { label: "Goal", value: "Share practical lessons" },
  { label: "Tone", value: "Direct, conversational" },
] as const;

/** Step 1: the sign-in button, then the brief Kruti works from. */
function ConnectVisual() {
  return (
    <VisualFrame glow="bg-kx-cobalt/20">
      <div className="flex items-center justify-center gap-2.5 rounded-full bg-[#0A66C2] px-4 py-2.5 text-sm font-semibold text-white shadow-[0_1px_0_0_rgb(255_255_255/0.25)_inset,0_10px_24px_-10px_rgb(10_102_194/0.7)]">
        <Linkedin className="h-4 w-4" />
        Continue with LinkedIn
      </div>
      <div className="mx-auto h-4 w-px bg-gradient-to-b from-[#0A66C2] to-kx-violet" />
      <div className="rounded-2xl border border-kx-line bg-kx-surface p-3.5 kx-card-shadow">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-gradient-to-br from-[#2563EB] to-[#6D4AE8] text-[11px] font-semibold text-white">
            PM
          </span>
          <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-kx-head">Profile brief</span>
          <SampleTag />
        </div>
        <dl className="mt-3 space-y-2 border-t border-kx-line pt-3">
          {BRIEF_ROWS.map((r) => (
            <div key={r.label} className="flex items-baseline gap-3 text-[13px]">
              <dt className="w-12 flex-none text-kx-muted">{r.label}</dt>
              <dd className="min-w-0 font-medium text-kx-ink">{r.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </VisualFrame>
  );
}

const PILLARS = ["Project lessons", "Planning", "Communication"] as const;
// Back cards sit narrower so the stack reads as depth, front card is full width.
const STACK_INSET = ["mx-5", "mx-2.5", "mx-0"] as const;

/** Step 2: content pillars feeding a stack of editable drafts. */
function DraftsVisual() {
  return (
    <VisualFrame glow="bg-kx-violet/20">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[13px] font-semibold text-kx-head">
          <Sparkles className="h-3.5 w-3.5 text-kx-violet" />
          Content pillars
        </span>
        <SampleTag />
      </div>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {PILLARS.map((p) => (
          <span key={p} className="rounded-full border border-kx-line bg-kx-surface px-2.5 py-1 text-xs font-medium text-kx-navy">
            {p}
          </span>
        ))}
      </div>
      <div className="mx-auto mt-2 flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-[#2563EB] to-[#6D4AE8] text-white">
        <ArrowDown className="h-3.5 w-3.5" strokeWidth={2.5} />
      </div>
      <div className="mt-2">
        {sampleDays.map((d, i) => (
          <div
            key={d.day}
            style={{ zIndex: i }}
            className={`relative rounded-xl border border-kx-line bg-kx-surface px-3 py-2.5 kx-card-shadow ${STACK_INSET[i] ?? "mx-0"} ${
              i > 0 ? "-mt-2" : ""
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <StageChip stage="drafted" />
              <span className="text-[11px] font-medium text-kx-muted">{d.format}</span>
            </div>
            <p className="mt-1.5 truncate text-[13px] font-medium text-kx-ink">{d.title}</p>
          </div>
        ))}
      </div>
    </VisualFrame>
  );
}

// Mid-week snapshot: Monday and Wednesday are out, Friday is queued.
const DAY_STAGE: readonly Stage[] = ["published", "published", "scheduled"];

/** Step 3: the week as a timeline, with "now" sitting between Wednesday and Friday. */
function PublishingVisual() {
  return (
    <VisualFrame glow="bg-kx-leaf/20">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold text-kx-head">This week on LinkedIn</span>
        <SampleTag />
      </div>
      <div className="mt-2.5 space-y-2">
        {sampleDays.map((d, i) => (
          <div key={d.day}>
            {i === 2 && (
              <div className="mb-2 flex items-center gap-2">
                <span className="h-px flex-1 bg-kx-marigold/60" />
                <span className="flex items-center gap-1.5 rounded-full bg-kx-marigold px-2 py-0.5 text-[11px] font-semibold text-kx-marigold-ink">
                  <span className="h-1.5 w-1.5 rounded-full bg-kx-marigold-ink" />
                  Now
                </span>
                <span className="h-px flex-1 bg-kx-marigold/60" />
              </div>
            )}
            <div className="flex items-center gap-3 rounded-2xl border border-kx-line bg-kx-surface p-2 kx-card-shadow">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={d.image} alt="" loading="lazy" className="h-14 w-14 flex-none rounded-xl border border-kx-line object-cover" />
              <div className="min-w-0 flex-1 pr-1">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <span className="whitespace-nowrap text-[13px] font-semibold tabular-nums text-kx-head">{d.when}</span>
                  <StageChip stage={DAY_STAGE[i] ?? "scheduled"} className="flex-none" />
                </div>
                <p className="mt-1 truncate text-xs text-kx-muted">{d.title}</p>
              </div>
            </div>
          </div>
        ))}
      </div>
    </VisualFrame>
  );
}

const VISUALS = [ConnectVisual, DraftsVisual, PublishingVisual] as const;

export default function HowItWorks() {
  return (
    <section id="how" className={`${SECTION} border-y border-kx-line bg-kx-wash`}>
      <div className={WRAP}>
        <SectionHeading
          eyebrow="How it works"
          title="Set it up once. It keeps going."
          lead="Three steps, about ten minutes. After that Kruti runs every week on its own."
        />

        <ol role="list" className="mt-14 grid list-none grid-cols-1 gap-8 sm:mt-16 xl:grid-cols-3">
          {steps.map((s, i) => {
            const Visual = VISUALS[i] ?? ConnectVisual;
            return (
              <li key={s.title} className="min-w-0">
                <Reveal delay={i * 80} className="relative h-full">
                  {/* Connector to the previous step: sits in the grid gap, level with the number badge. */}
                  {i > 0 && (
                    <>
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-8 left-[50px] h-8 w-px bg-gradient-to-b from-kx-cobalt to-kx-violet xl:-left-8 xl:top-[50px] xl:h-px xl:w-8 xl:bg-gradient-to-r"
                      />
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-[30px] left-9 z-10 flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-[#2563EB] to-[#6D4AE8] text-white ring-4 ring-kx-wash xl:-left-[30px] xl:top-9"
                      >
                        <ArrowDown className="h-3.5 w-3.5 xl:hidden" strokeWidth={2.5} />
                        <ArrowRight className="hidden h-3.5 w-3.5 xl:block" strokeWidth={2.5} />
                      </span>
                    </>
                  )}
                  {/* Below xl: text beside the visual from md up, so a full-width card does not look empty. */}
                  <div className={`${CARD} relative flex h-full flex-col gap-6 overflow-hidden p-7 md:grid md:grid-cols-2 md:items-center md:gap-8 xl:flex xl:items-stretch xl:gap-6`}>
                    <span aria-hidden="true" className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-kx-cobalt/50 to-transparent" />
                    <div>
                      <div className="flex items-center gap-3">
                        <span className="flex h-11 w-11 flex-none items-center justify-center rounded-xl bg-gradient-to-br from-[#2563EB] to-[#6D4AE8] font-kxd text-lg font-semibold tabular-nums text-white shadow-[0_1px_0_0_rgb(255_255_255/0.3)_inset,0_10px_22px_-10px_rgb(37_99_235/0.7)]">
                          {i + 1}
                        </span>
                        <span className="rounded-full border border-kx-line bg-kx-wash px-3 py-1 text-[13px] font-semibold text-kx-navy">
                          {s.when}
                        </span>
                      </div>
                      <h3 className="mt-5 font-kxd text-xl font-semibold tracking-tight text-kx-head">{s.title}</h3>
                      <p className="mt-2.5 text-[15px] leading-relaxed text-kx-muted">{s.desc}</p>
                    </div>
                    {/* Stacked layouts: the panel sits closer to the card edge, which gives the mock-up room at 375px. */}
                    <div className="-mx-3 -mb-3 flex flex-1 flex-col md:m-0 xl:-mx-3 xl:-mb-3">
                      <Visual />
                    </div>
                  </div>
                </Reveal>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
