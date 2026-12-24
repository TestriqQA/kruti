"use client";

import { Check, Info, Mail, PenLine, Plus, Sparkles, X } from "lucide-react";
import { compareRows, faqs, free, pro, sampleDays } from "./content";
import { CARD, FOCUS, PrimaryButton, Reveal, SECTION, SectionHeading, StageChip, WRAP } from "./ui";

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
/** The posting days that slip in the "without" week. */
const MISSED: readonly string[] = ["Wed", "Fri"];
/** Both strips share one grid so the two weeks line up day for day. */
const STRIP = "grid grid-cols-7 gap-1.5 sm:gap-2.5";
const DAY_LABEL = "text-center text-[11px] font-semibold tabular-nums sm:text-xs";
/** One slot of the row under each strip. No side padding: the stage chip needs the full column at 375px. */
const NOTE_CELL = "flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl border border-kx-line bg-kx-wash py-2.5";

function WeekWithout() {
  return (
    <div aria-hidden="true">
      <div className={STRIP}>
        {WEEK.map((d) => {
          const missed = MISSED.includes(d);
          return (
            <div key={d} className="min-w-0">
              <p className={`${DAY_LABEL} text-kx-muted`}>{d}</p>
              <div
                className={`mt-2 flex aspect-square flex-col items-center justify-center gap-0.5 rounded-lg border sm:rounded-xl ${
                  missed ? "border-kx-red/25 bg-kx-red/[0.07]" : "border-kx-line bg-kx-wash"
                }`}
              >
                {missed && (
                  <>
                    <X className="h-3 w-3 text-kx-red sm:h-4 sm:w-4" strokeWidth={3} />
                    <span className="hidden text-[11px] font-semibold leading-none text-kx-red sm:block">Missed</span>
                  </>
                )}
                {d === "Sun" && <PenLine className="h-3.5 w-3.5 text-kx-muted/70 sm:h-4 sm:w-4" />}
              </div>
            </div>
          );
        })}
      </div>
      {/* Same three-slot row as the other card, so the two weeks read line for line. */}
      <div className="mt-3 grid grid-cols-3 gap-1.5 sm:gap-2">
        {sampleDays.filter((s) => MISSED.includes(s.short)).map((s) => (
          <div key={s.short} className={NOTE_CELL}>
            <span className="whitespace-nowrap text-[11px] font-semibold tabular-nums text-kx-muted sm:text-xs">{s.when}</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-kx-red/10 px-2 py-0.5 text-[11px] font-semibold text-kx-red">
              <X className="h-3 w-3" strokeWidth={2.75} />
              Missed
            </span>
          </div>
        ))}
        <div className={NOTE_CELL}>
          <span className="text-[11px] font-semibold text-kx-muted sm:text-xs">Sun night</span>
          <span className="px-1.5 text-center text-[11px] italic leading-tight text-kx-muted sm:text-xs">Write something tonight?</span>
        </div>
      </div>
    </div>
  );
}

function WeekWith() {
  return (
    <div aria-hidden="true">
      <div className={STRIP}>
        {WEEK.map((d) => {
          const post = sampleDays.find((s) => s.short === d);
          return (
            <div key={d} className="min-w-0">
              <p className={`${DAY_LABEL} ${post ? "text-kx-head" : "text-kx-muted"}`}>{d}</p>
              <div className="relative mt-2">
                {post ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={post.image}
                      alt=""
                      loading="lazy"
                      className="aspect-square w-full rounded-lg object-cover ring-1 ring-kx-cobalt/30 kx-card-shadow sm:rounded-xl"
                    />
                    <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-kx-leaf ring-2 ring-kx-surface sm:h-5 sm:w-5">
                      <Check className="h-2.5 w-2.5 text-kx-surface sm:h-3 sm:w-3" strokeWidth={3.5} />
                    </span>
                  </>
                ) : (
                  <div className="flex aspect-square items-center justify-center rounded-lg border border-kx-line bg-kx-wash sm:rounded-xl">
                    <span className="h-1 w-1 rounded-full bg-kx-muted/40" />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {/* The chip is wider than a day column, so each post's stage sits in its own row below. */}
      <div className="mt-3 grid grid-cols-3 gap-1.5 sm:gap-2">
        {sampleDays.map((s) => (
          <div key={s.short} className={NOTE_CELL}>
            <span className="whitespace-nowrap text-[11px] font-semibold tabular-nums text-kx-head sm:text-xs">{s.when}</span>
            <StageChip stage="published" className="whitespace-nowrap" />
          </div>
        ))}
      </div>
    </div>
  );
}

function CompareList({ side }: { side: "without" | "with" }) {
  const good = side === "with";
  return (
    <ul className="mt-7 space-y-4 border-t border-kx-line pt-7">
      {compareRows.map((r) => (
        <li key={r.topic} className="flex items-start gap-3">
          <span
            className={`mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-full ${
              good ? "bg-kx-leaf-tint text-kx-leaf" : "bg-kx-red/10 text-kx-red"
            }`}
          >
            {good ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : <X className="h-3.5 w-3.5" strokeWidth={3} />}
          </span>
          <p className="min-w-0 leading-snug">
            <span className="block text-[13px] font-semibold text-kx-muted">{r.topic}</span>
            <span className={`text-[15px] sm:text-base ${good ? "font-semibold text-kx-head" : "text-kx-muted"}`}>
              {good ? r.with : r.without}
            </span>
          </p>
        </li>
      ))}
    </ul>
  );
}

export function Compare() {
  return (
    <section className={`${SECTION} border-y border-kx-line bg-kx-wash`}>
      <div className={WRAP}>
        <SectionHeading eyebrow="Before and after" title="The same week, with and without Kruti." />
        <div className="mt-14 grid items-stretch gap-6 lg:grid-cols-2 lg:gap-8">
          <Reveal className="h-full">
            <div className="h-full rounded-3xl border border-kx-line bg-kx-surface/80 p-5 sm:p-8">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-kxd text-2xl font-semibold tracking-tight text-kx-muted">Without Kruti</h3>
                <span className="rounded-full border border-kx-line bg-kx-wash px-2.5 py-1 text-xs font-semibold text-kx-muted">Sample week</span>
              </div>
              <div className="mt-6">
                <WeekWithout />
              </div>
              <CompareList side="without" />
            </div>
          </Reveal>

          <Reveal delay={120} className="h-full">
            <div className="relative h-full">
              <div aria-hidden="true" className="absolute -inset-4 rounded-[40px] bg-gradient-to-br from-kx-cobalt/25 via-kx-violet/20 to-kx-leaf/20 blur-3xl" />
              {/* 1px gradient border: the padding of this wrapper is the border. */}
              <div className="relative h-full rounded-3xl bg-gradient-to-br from-kx-cobalt via-kx-violet to-kx-leaf p-px kx-float-shadow">
                <div className="h-full rounded-[23px] bg-kx-surface p-5 sm:p-8">
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="font-kxd text-2xl font-semibold tracking-tight text-kx-head">
                      With <span className="kx-gradient-text">Kruti</span>
                    </h3>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-kx-cobalt-tint px-2.5 py-1 text-xs font-semibold text-kx-cobalt">
                      <Sparkles className="h-3.5 w-3.5" /> Sample week
                    </span>
                  </div>
                  <div className="mt-6">
                    <WeekWith />
                  </div>
                  <CompareList side="with" />
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

export function Pricing({ onStart }: { onStart: () => void }) {
  return (
    <section id="pricing" className={`${SECTION} bg-kx-page`}>
      <div className={WRAP}>
        <SectionHeading
          eyebrow="Pricing"
          title="Start free, upgrade when you want more."
          lead="No credit card to start. Cancel anytime. Payments are handled by Razorpay."
        />
        <div className="mx-auto mt-14 grid max-w-5xl items-stretch gap-6 lg:grid-cols-[0.85fr_1.15fr] lg:gap-8">
          <Reveal className="h-full">
            <div className={`${CARD} flex h-full flex-col bg-gradient-to-b from-kx-cobalt-tint/60 via-kx-surface to-kx-surface p-8`}>
              <h3 className="font-kxd text-xl font-semibold tracking-tight text-kx-head">{free.name}</h3>
              <p className="mt-5 font-kxd text-6xl font-semibold tabular-nums tracking-[-0.03em] text-kx-head">{free.price}</p>
              <p className="mt-2 text-[15px] text-kx-muted">{free.period}</p>
              <ul className="mt-7 space-y-3.5 border-t border-kx-line pt-7">
                {free.features.map((f) => (
                  <li key={f} className="flex items-start gap-3 text-[15px] leading-snug text-kx-ink">
                    <span className="mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-full bg-kx-leaf-tint text-kx-leaf">
                      <Check className="h-3 w-3" strokeWidth={3} />
                    </span>
                    {f}
                  </li>
                ))}
              </ul>
              <p className="mt-6 flex items-start gap-2 text-[13px] leading-snug text-kx-muted">
                <Info className="mt-px h-4 w-4 flex-none" />
                {free.note}
              </p>
              <div className="mt-auto pt-8">
                <PrimaryButton onClick={onStart} full />
              </div>
            </div>
          </Reveal>

          <Reveal delay={120} className="h-full">
            {/* 1px gradient ring: the padding of this wrapper is the ring. */}
            <div className="h-full rounded-[32px] bg-gradient-to-br from-[#7AA5FF]/70 via-white/10 to-[#B09EFF]/60 p-px kx-float-shadow">
              <div className="kx-deep-bg relative flex h-full flex-col overflow-hidden rounded-[31px] p-8 text-kx-deep-ink sm:p-10">
                <div aria-hidden="true" className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#2563EB]/35 blur-3xl" />
                <div aria-hidden="true" className="absolute -bottom-32 -left-20 h-72 w-72 rounded-full bg-[#6D4AE8]/25 blur-3xl" />
                <div aria-hidden="true" className="absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent" />
                <div className="relative flex h-full flex-col">
                  <span className="inline-flex w-fit items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[13px] font-semibold">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#7AA5FF]" />
                    Everything included
                  </span>
                  <h3 className="mt-5 font-kxd text-2xl font-semibold tracking-tight">{pro.name}</h3>
                  <div className="mt-5 flex flex-col gap-5 sm:flex-row sm:items-end sm:gap-8">
                    <div>
                      <p className="text-[13px] font-semibold text-kx-deep-muted">In India</p>
                      <p className="mt-1 flex items-baseline gap-1.5">
                        <span className="font-kxd text-5xl font-semibold tabular-nums tracking-[-0.03em] sm:text-6xl">{pro.priceIndia}</span>
                        <span className="text-base text-kx-deep-muted">{pro.period}</span>
                      </p>
                    </div>
                    <div className="border-t border-white/15 pt-5 sm:border-l sm:border-t-0 sm:pl-8 sm:pt-0">
                      <p className="text-[13px] font-semibold text-kx-deep-muted">Outside India</p>
                      <p className="mt-1 flex items-baseline gap-1.5">
                        <span className="font-kxd text-3xl font-semibold tabular-nums tracking-[-0.03em] sm:text-4xl">{pro.priceWorld}</span>
                        <span className="text-base text-kx-deep-muted">{pro.period}</span>
                      </p>
                    </div>
                  </div>
                  <ul className="mt-8 grid gap-x-8 gap-y-3.5 border-t border-white/10 pt-8 sm:grid-cols-2">
                    {pro.features.map((f) => (
                      <li key={f} className="flex items-start gap-3 text-[15px] leading-snug">
                        <span className="mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-full bg-[#48D6A4]/15 text-[#48D6A4]">
                          <Check className="h-3 w-3" strokeWidth={3} />
                        </span>
                        {f}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-auto flex flex-col items-start gap-4 pt-9 sm:flex-row sm:items-center">
                    <PrimaryButton onClick={onStart} onDark>
                      Start on the Free plan
                    </PrimaryButton>
                    <p className="text-[13px] text-kx-deep-muted">
                      You are charged only when you subscribe. This is the current price; it may change in the future.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

export function Faq() {
  return (
    <section id="faq" className={`${SECTION} border-t border-kx-line bg-kx-wash`}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: faqs.map((f) => ({
              "@type": "Question",
              name: f.q,
              acceptedAnswer: { "@type": "Answer", text: f.a },
            })),
          }),
        }}
      />
      <div className={`${WRAP} grid gap-12 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16`}>
        <div className="lg:sticky lg:top-28 lg:self-start">
          <SectionHeading align="left" eyebrow="FAQ" title="Questions people ask first." />
          <Reveal delay={80}>
            <p className="mt-7 flex flex-wrap items-center gap-x-3 gap-y-2 text-[17px] text-kx-muted">
              Something else?
              <a
                href="/contact"
                className={`inline-flex items-center gap-2 rounded-full border border-kx-line bg-kx-surface px-4 py-2 text-[15px] font-semibold text-kx-head kx-card-shadow transition-colors hover:border-kx-cobalt/50 ${FOCUS}`}
              >
                <Mail className="h-4 w-4 text-kx-cobalt" />
                Write to us
              </a>
            </p>
          </Reveal>
        </div>
        <Reveal delay={120}>
          <div className={`${CARD} divide-y divide-kx-line overflow-hidden`}>
            {faqs.map((f, i) => (
              <details key={f.q} className="group" open={i === 0}>
                <summary
                  className={`flex cursor-pointer list-none items-center justify-between gap-4 px-6 py-5 text-[17px] font-semibold text-kx-head transition-colors hover:bg-kx-wash/60 sm:px-8 [&::-webkit-details-marker]:hidden focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-kx-cobalt`}
                >
                  <span className="min-w-0">{f.q}</span>
                  <span
                    aria-hidden="true"
                    className="flex h-9 w-9 flex-none items-center justify-center rounded-full bg-kx-cobalt-tint text-kx-cobalt transition-transform duration-200 group-open:rotate-45 motion-reduce:transition-none"
                  >
                    <Plus className="h-4 w-4" strokeWidth={2.5} />
                  </span>
                </summary>
                <p className="px-6 pb-6 pr-16 text-base leading-relaxed text-kx-muted sm:px-8 sm:pr-20">{f.a}</p>
              </details>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}

const CTA_ART = "absolute hidden rounded-2xl border border-white/15 object-cover shadow-[0_30px_60px_-20px_rgb(0_0_0/0.7)]";

export function FinalCta({ onStart }: { onStart: () => void }) {
  return (
    <section className="bg-kx-page py-20 sm:py-28">
      <div className={WRAP}>
        <Reveal>
          <div className="kx-deep-bg relative overflow-hidden rounded-[36px] px-6 py-16 text-center text-kx-deep-ink kx-float-shadow sm:px-16 sm:py-20">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0">
              <div
                className="absolute inset-0"
                style={{
                  backgroundImage: "radial-gradient(rgb(255 255 255 / 0.1) 1px, transparent 1px)",
                  backgroundSize: "22px 22px",
                  maskImage: "radial-gradient(70% 70% at 50% 40%, #000 30%, transparent 100%)",
                  WebkitMaskImage: "radial-gradient(70% 70% at 50% 40%, #000 30%, transparent 100%)",
                }}
              />
              <div className="absolute -top-40 left-1/2 h-80 w-[36rem] max-w-full -translate-x-1/2 rounded-full bg-[#2563EB]/40 blur-3xl" />
              <div className="absolute -bottom-32 -left-16 h-72 w-72 rounded-full bg-[#6D4AE8]/30 blur-3xl" />
              <div className="absolute -bottom-32 -right-16 h-72 w-72 rounded-full bg-[#2563EB]/25 blur-3xl" />
              {/* Real renderer output, cropped by the panel edge so it never sits under the text. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/home/flowchart.webp" alt="" loading="lazy" className={`${CTA_ART} -bottom-24 left-28 w-44 rotate-[7deg] opacity-80 lg:block`} />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/home/quote.webp" alt="" loading="lazy" className={`${CTA_ART} -bottom-10 -left-8 w-40 -rotate-[9deg] md:block lg:-bottom-12 lg:w-52`} />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/home/playbook.webp" alt="" loading="lazy" className={`${CTA_ART} -bottom-24 right-28 w-44 -rotate-[6deg] opacity-80 lg:block`} />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/home/chart.webp" alt="" loading="lazy" className={`${CTA_ART} -bottom-10 -right-8 w-40 rotate-[8deg] md:block lg:-bottom-12 lg:w-52`} />
            </div>
            <div className="relative mx-auto max-w-3xl">
              <h2 className="text-balance font-kxd text-4xl font-semibold leading-[1.05] tracking-[-0.03em] sm:text-6xl">
                Next week could already be scheduled.
              </h2>
              <p className="mx-auto mt-6 max-w-xl text-[17px] leading-relaxed text-kx-deep-muted sm:text-lg">
                Connect LinkedIn, answer a few questions, and your first posts are ready to review.
              </p>
              <div className="mt-9">
                <PrimaryButton onClick={onStart} onDark />
              </div>
              <p className="mt-5 text-sm text-kx-deep-muted">Free plan. No credit card needed.</p>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
