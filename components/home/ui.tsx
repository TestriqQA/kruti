"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Clock, Globe, Linkedin, MessageCircle, PencilLine, Repeat2, Send, ThumbsUp } from "lucide-react";

/**
 * Shared pieces of the public pages (Dec 2026 redesign). Every section is built
 * from these so headings, buttons, spacing and motion stay the same across
 * the page. Colours come from the kx-* tokens in app/globals.css.
 */

export const WRAP = "mx-auto w-full max-w-[1200px] px-5 sm:px-8";
export const SECTION = "scroll-mt-24 py-20 sm:py-28";
export const FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kx-cobalt";
/** A raised card on the light page. */
export const CARD = "rounded-3xl border border-kx-line bg-kx-surface kx-card-shadow";
/** A card inside a dark band (kx-deep-bg). */
export const DEEP_CARD = "rounded-3xl border border-white/10 bg-white/[0.06] backdrop-blur-sm";

/** The original logo file. It has navy lettering, so on a dark background it sits on a white plate. */
export function BrandLogo({ className = "h-11", onDark = false }: { className?: string; onDark?: boolean }) {
  return (
    <span className={`inline-flex items-center rounded-xl ${onDark ? "bg-white px-2.5 py-1" : "dark:bg-white dark:px-2.5 dark:py-1"}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.png" alt="Kruti.io" className={`w-auto ${className}`} />
    </span>
  );
}

/**
 * Fades and lifts its children in the first time they scroll into view. No motion when the visitor asks for less.
 *
 * The server HTML is always visible. Only JavaScript hides a block, and only one
 * that is still below the screen when the page comes alive, so nothing on the
 * first screen waits for hydration and a visitor whose scripts never run still
 * sees the whole page.
 */
export function Reveal({
  children,
  delay = 0,
  className = "",
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    // Already on screen (or above it, after an anchor jump): leave it as it is.
    if (el.getBoundingClientRect().top < window.innerHeight) return;
    setShown(false);
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShown(true);
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      style={{ transitionDelay: shown ? `${delay}ms` : "0ms" }}
      className={`transition-[opacity,transform] duration-500 ease-out motion-reduce:transition-none ${
        shown ? "translate-y-0 opacity-100" : "translate-y-5 opacity-0"
      } ${className}`}
    >
      {children}
    </div>
  );
}

/** Small pill above a section heading, saying which part of the page this is. */
export function Eyebrow({ children, onDark = false }: { children: React.ReactNode; onDark?: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold ${
        onDark ? "border-white/15 bg-white/10 text-kx-deep-ink" : "border-kx-line bg-kx-surface text-kx-navy kx-card-shadow"
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${onDark ? "bg-[#7AA5FF]" : "bg-kx-cobalt"}`} />
      {children}
    </span>
  );
}

export function SectionHeading({
  eyebrow,
  title,
  lead,
  align = "center",
  onDark = false,
}: {
  eyebrow?: string;
  title: React.ReactNode;
  lead?: React.ReactNode;
  align?: "center" | "left";
  onDark?: boolean;
}) {
  const centered = align === "center";
  return (
    <Reveal className={centered ? "mx-auto max-w-3xl text-center" : "max-w-2xl"}>
      {eyebrow && <Eyebrow onDark={onDark}>{eyebrow}</Eyebrow>}
      <h2
        className={`mt-5 font-kxd text-[2.1rem] font-semibold leading-[1.08] tracking-[-0.03em] sm:text-5xl ${
          onDark ? "text-kx-deep-ink" : "text-kx-head"
        }`}
      >
        {title}
      </h2>
      {lead && (
        <p className={`mt-5 text-[17px] leading-relaxed sm:text-lg ${onDark ? "text-kx-deep-muted" : "text-kx-muted"} ${centered ? "mx-auto max-w-2xl" : ""}`}>
          {lead}
        </p>
      )}
    </Reveal>
  );
}

/** The main call to action. Always says what happens: signing in with LinkedIn. */
export function PrimaryButton({
  onClick,
  children = "Start free with LinkedIn",
  full = false,
  size = "lg",
  onDark = false,
}: {
  onClick: () => void;
  children?: React.ReactNode;
  full?: boolean;
  size?: "md" | "lg";
  onDark?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group inline-flex items-center justify-center gap-2.5 rounded-full font-semibold transition-all duration-200 ${FOCUS} ${
        size === "lg" ? "px-7 py-3.5 text-[15px]" : "px-5 py-2.5 text-sm"
      } ${
        onDark
          ? "bg-white text-[#0B1226] shadow-[0_10px_30px_-10px_rgb(255_255_255/0.5)] hover:bg-[#EAF1FF]"
          : "bg-kx-btn text-white shadow-[0_1px_0_0_rgb(255_255_255/0.25)_inset,0_12px_28px_-10px_rgb(37_99_235/0.65)] hover:-translate-y-0.5 hover:bg-kx-btn-hover"
      } ${full ? "w-full" : ""}`}
    >
      <Linkedin className={size === "lg" ? "h-[18px] w-[18px]" : "h-4 w-4"} />
      {children}
    </button>
  );
}

/** Secondary action: an in-page link styled as a quiet pill. */
export function GhostLink({ href, children, onDark = false }: { href: string; children: React.ReactNode; onDark?: boolean }) {
  return (
    <a
      href={href}
      className={`inline-flex items-center justify-center rounded-full border px-7 py-3.5 text-[15px] font-semibold transition-colors ${FOCUS} ${
        onDark
          ? "border-white/20 text-kx-deep-ink hover:bg-white/10"
          : "border-kx-line bg-kx-surface text-kx-head kx-card-shadow hover:border-kx-cobalt/50"
      }`}
    >
      {children}
    </a>
  );
}

export type Stage = "drafted" | "scheduled" | "published";

const STAGE: Record<Stage, { word: string; icon: typeof Check; cls: string }> = {
  drafted: { word: "Drafted", icon: PencilLine, cls: "bg-kx-violet-tint text-kx-violet" },
  scheduled: { word: "Scheduled", icon: Clock, cls: "bg-kx-cobalt-tint text-kx-cobalt" },
  published: { word: "Published", icon: Check, cls: "bg-kx-leaf-tint text-kx-leaf" },
};

/** A post's stage: always an icon and the word, never colour alone. */
export function StageChip({ stage, className = "" }: { stage: Stage; className?: string }) {
  const s = STAGE[stage];
  const Icon = s.icon;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${s.cls} ${className}`}>
      <Icon className="h-3 w-3" strokeWidth={2.75} />
      {s.word}
    </span>
  );
}

/**
 * A LinkedIn-style post, in the system font on purpose: it shows what lands on
 * LinkedIn, not Kruti's own interface. No reaction counts, because none are real.
 */
export function LinkedInPost({
  lines,
  image,
  imageAlt,
  clamp = false,
  className = "",
}: {
  lines: readonly string[];
  image: string;
  imageAlt: string;
  /** Show only the first lines, as LinkedIn does before "see more". */
  clamp?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`overflow-hidden rounded-2xl border border-black/[0.08] bg-white text-[#191919] dark:border-white/10 dark:bg-[#1B1F23] dark:text-[#E9E9E9] ${className}`}
      style={{ fontFamily: '-apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif' }}
    >
      <div className="flex items-center gap-3 px-4 pt-4">
        <div className="flex h-11 w-11 flex-none items-center justify-center rounded-full bg-gradient-to-br from-[#2563EB] to-[#6D4AE8] text-sm font-semibold text-white">
          PM
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold leading-tight">Sample profile</p>
          <p className="truncate text-xs text-[#666] dark:text-[#A8A8A8]">Project manager</p>
          <p className="flex items-center gap-1 text-xs text-[#666] dark:text-[#A8A8A8]">
            Just now <Globe className="h-3 w-3" />
          </p>
        </div>
      </div>
      <div className={`px-4 py-3 text-sm leading-relaxed ${clamp ? "line-clamp-3" : "space-y-2.5"}`}>
        {lines.map((l) => (
          <p key={l}>{l}</p>
        ))}
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={image} alt={imageAlt} loading="lazy" className="aspect-square w-full border-y border-black/5 object-cover dark:border-white/10" />
      <div className="flex justify-between px-3 py-1 text-[#666] dark:text-[#A8A8A8]" aria-hidden="true">
        {[
          { icon: ThumbsUp, label: "Like" },
          { icon: MessageCircle, label: "Comment" },
          { icon: Repeat2, label: "Repost" },
          { icon: Send, label: "Send" },
        ].map(({ icon: Icon, label }) => (
          <span key={label} className="flex items-center gap-1.5 px-2 py-2 text-xs font-semibold">
            <Icon className="h-4 w-4" /> <span className="hidden sm:inline">{label}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
