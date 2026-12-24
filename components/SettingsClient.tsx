"use client";

import DeleteAccountSection from "@/components/DeleteAccountSection";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useHydrated } from "@/hooks/useHydrated";
import { Save, Loader2, CheckCircle, Plus, X, CreditCard, AlertCircle, AlertTriangle, RefreshCw, ChevronDown, Circle } from "lucide-react";
import Avatar from "@/components/Avatar";
import { cn, safeJsonParse } from "@/lib/utils";
import { parsePostingSchedule, type PostingSchedule } from "@/lib/posting-schedule";
import {
  readTonePrefs,
  MIN_HEADLINE_CHARS,
  MIN_SUMMARY_CHARS,
  MIN_SKILLS,
  MIN_CONTENT_GOALS,
  MIN_CONTENT_STYLES,
  MIN_AUDIENCE_CHARS,
  MAX_AUDIENCE_CHARS,
  type ProfileGap,
} from "@/lib/profile-completeness";

interface Subscription {
  status: string;
  currentPeriodEnd: Date | string | null;
  razorpayCustomerId: string | null;
  razorpaySubscriptionId: string | null;
  currency: string | null;
  /**
   * The status to show, from subscriptionView() on the server: "active" or
   * "cancel_pending" while a paid row is running, "expired" once it is past
   * its end (plus grace), "past_due" / "unpaid" / "canceled" as stored, and
   * "free" for everything else. Every branch of the subscription card reads
   * this, never `status`, so the card agrees with the gates.
   */
  displayStatus: string;
}

interface User {
  id: string;
  name?: string | null;
  email?: string | null;
  image?: string | null;
  headline?: string | null;
  summary?: string | null;
  skills?: string | null;
  industry?: string | null;
  tonePrefs?: string | null;
  positioning?: string | null;
  contentGoals?: string | null;
  contentStyles?: string | null;
  targetAudience?: string | null;
  humanMode?: boolean | null;
  postingSchedule?: string | null;
  postSignature?: string | null;
  timezone?: string | null;
  subscription?: Subscription | null;
  /**
   * The plan the account is on, from subscriptionView() on the server. An
   * admin or lifetime account is "pro" whatever its row says.
   */
  plan?: "free" | "pro";
}

const INDUSTRIES = [
  "Technology", "Finance", "Healthcare", "Marketing", "Sales",
  "Education", "Consulting", "Legal", "Real Estate", "Media",
  "Manufacturing", "Retail", "Non-profit", "Other",
];

const TONES = [
  { value: "professional", label: "Professional", desc: "Formal, data-driven, industry expert" },
  { value: "conversational", label: "Conversational", desc: "Friendly, approachable, relatable" },
  { value: "inspirational", label: "Inspirational", desc: "Motivating, story-driven, uplifting" },
  { value: "educational", label: "Educational", desc: "Teaching, how-to, step-by-step" },
];

const POSITIONING_OPTIONS = [
  { value: "Thought Leader", desc: "Share bold opinions and future predictions" },
  { value: "Industry Expert", desc: "Demonstrate deep technical knowledge" },
  { value: "Storyteller", desc: "Engage through personal journeys" },
  { value: "Educator", desc: "Teach practical skills and frameworks" },
  { value: "Entertainer", desc: "Combine insight with humor and personality" },
  { value: "Contrarian", desc: "Challenge conventional wisdom and mainstream thinking" },
  { value: "Practitioner", desc: "Share real-world experience and tactical insights" },
  { value: "Community Builder", desc: "Connect people and foster meaningful conversations" },
];

import ChipMultiSelect from "@/components/ChipMultiSelect";
import { useToast } from "@/components/Toast";

const CONTENT_GOALS = [
  "Lead Generation", "Network Building", "Brand Awareness",
  "Job Seeking", "Sales / Business Development", "Recruiting Top Talent",
];

const CONTENT_STYLES = [
  "Problem Agitation Solution", "Narrative / Story", "List / Tips",
  "Data-driven Insights", "Personal Story", "Case Study",
  "How-to / Tutorial", "Motivational", "Contrarian Take",
  "Q&A Format", "Behind the Scenes", "Predictions & Trends",
  "Lessons Learned", "Social Proof / Results",
];

const DAYS_OF_WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** Subscription states in the user's words. The rest are worded where they are shown. */
const STATUS_LABEL: Record<string, string> = {
  cancel_pending: "Cancelled",
  canceled: "Cancelled",
  past_due: "Payment failed",
  unpaid: "Payment failed",
};

/**
 * Below-field note: the server's reason when a save was rejected, otherwise a
 * live count against the minimum the AI prompts need.
 *
 * Thresholds come from lib/profile-completeness.ts, the same module the profile
 * route validates with, so this can never promise a value the save will refuse.
 */
function FieldNote({
  error,
  count,
  min,
  max,
  hint,
}: {
  error?: string;
  count?: number;
  min?: number;
  max?: number;
  hint?: string;
}) {
  if (error) {
    return (
      <p className="flex items-start gap-1.5 text-xs text-bad mt-1">
        <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 mt-px" />
        {error}
      </p>
    );
  }
  if (count === undefined) {
    return hint ? <p className="text-xs text-text-3 mt-1">{hint}</p> : null;
  }
  const short = min !== undefined && count < min;
  return (
    <div className="flex items-start justify-between gap-3 mt-1">
      {hint ? <p className="text-xs text-text-3">{hint}</p> : <span />}
      <p
        className={`text-xs flex-shrink-0 ${
          short ? "text-warn" : "text-text-3"
        }`}
      >
        {max !== undefined ? `${count}/${max}` : count}
        {short ? ` - ${min - count} more needed` : ""}
      </p>
    </div>
  );
}

export default function SettingsClient({ user }: { user: User | null }) {
  const { toast } = useToast();
  const router = useRouter();
  // Billing dates print in the browser's own locale and timezone. The server
  // has neither, so the hydration render uses a fixed format on both sides.
  const hydrated = useHydrated();
  const localDate = (d: Date | string) =>
    hydrated
      ? new Date(d).toLocaleDateString()
      : new Date(d).toLocaleDateString("en-US", { timeZone: "UTC" });

  // Basic profile
  const [headline, setHeadline] = useState(user?.headline ?? "");
  const [summary, setSummary] = useState(user?.summary ?? "");
  const [industry, setIndustry] = useState(user?.industry ?? "");
  // safeJsonParse, not a bare JSON.parse. These columns hold JSON in a TEXT
  // field, and one corrupt or double-encoded row used to throw during render -
  // which 500'd the entire Settings page, leaving the user no way to fix the
  // very field that was broken.
  const [skills, setSkills] = useState<string[]>(() =>
    safeJsonParse<string[]>(user?.skills, [])
  );
  const [skillInput, setSkillInput] = useState("");
  const [tone, setTone] = useState<string>(
    () => readTonePrefs(user?.tonePrefs).key ?? "professional"
  );
  // Voice notes are edited only in the app. Held here so a save sends them
  // back unchanged - the server stores what it is sent, and a tone without
  // notes would delete them.
  const [voiceNotes] = useState(() => readTonePrefs(user?.tonePrefs).voice);

  // Content positioning
  const [positioning, setPositioning] = useState(user?.positioning ?? "");
  const [contentGoals, setContentGoals] = useState<string[]>(() =>
    safeJsonParse<string[]>(user?.contentGoals, [])
  );
  const [contentStyles, setContentStyles] = useState<string[]>(() =>
    safeJsonParse<string[]>(user?.contentStyles, [])
  );
  const [targetAudience, setTargetAudience] = useState(user?.targetAudience ?? "");

  // Human mode
  const [humanMode, setHumanMode] = useState(user?.humanMode ?? false);

  // Post signature
  const [postSignature, setPostSignature] = useState(user?.postSignature ?? "");

  // Posting schedule. Parsed through the shared helper so the default shown here
  // is byte-for-byte the default the scheduler applies (and malformed JSON stored
  // on the user can no longer throw during render).
  const [postingSchedule, setPostingSchedule] = useState<PostingSchedule>(() =>
    parsePostingSchedule(user?.postingSchedule)
  );

  // Timezone
  const [timezone, setTimezone] = useState(
    user?.timezone ?? (() => {
      try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return "Asia/Kolkata"; }
    })()
  );

  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  /** Per-field reasons returned by the profile route on a 400. */
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  /** Completeness gaps on the SAVED row - what still blocks generation. */
  const [profileGaps, setProfileGaps] = useState<ProfileGap[]>([]);
  /**
   * What the AI prompts actually need, measured against the live form rather
   * than the saved record - so the rail moves as you type. The thresholds are
   * imported, never inlined, so this cannot drift from what the save enforces.
   */
  const checks = [
    { id: "profile", label: "Headline", ok: headline.trim().length >= MIN_HEADLINE_CHARS },
    { id: "profile", label: "Summary", ok: summary.trim().length >= MIN_SUMMARY_CHARS },
    { id: "profile", label: "Skills", ok: skills.length >= MIN_SKILLS },
    { id: "content", label: "Goals", ok: contentGoals.length >= MIN_CONTENT_GOALS },
    { id: "content", label: "Styles", ok: contentStyles.length >= MIN_CONTENT_STYLES },
    { id: "content", label: "Audience", ok: targetAudience.trim().length >= MIN_AUDIENCE_CHARS },
  ];
  const ready = checks.filter((c) => c.ok).length;
  const allReady = ready === checks.length;

  const [cancelLoading, setCancelLoading] = useState(false);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [invoices, setInvoices] = useState<Array<{
    id: string; date: string | null; amount: number;
    currency: string; status: string; method?: string;
  }>>([]);
  const [invoicesLoading, setInvoicesLoading] = useState(false);
  const [invoicesLoaded, setInvoicesLoaded] = useState(false);

  // LinkedIn token status
  const [tokenStatus, setTokenStatus] = useState<{
    hasToken: boolean;
    isExpired: boolean;
    expiresInDays: number | null;
    refreshable: boolean;
  } | null>(null);

  useEffect(() => {
    fetch("/api/profile/token-status")
      .then((r) => r.json())
      .then(setTokenStatus)
      .catch(() => null);
  }, []);

  async function loadInvoices() {
    setInvoicesLoading(true);
    try {
      const res = await fetch("/api/subscription/invoices");
      const data = await res.json();
      setInvoices(data.invoices || []);
      setInvoicesLoaded(true);
    } catch (err) {
      console.error("Failed to load invoices:", err);
    } finally {
      setInvoicesLoading(false);
    }
  }

  function addSkill() {
    const s = skillInput.trim();
    if (s && !skills.includes(s)) {
      setSkills([...skills, s]);
      setSkillInput("");
    }
  }

  function removeSkill(skill: string) {
    setSkills(skills.filter((s) => s !== skill));
  }

  function toggleDay(day: string) {
    setPostingSchedule((s) => ({
      ...s,
      days: s.days.includes(day) ? s.days.filter((d) => d !== day) : [...s.days, day],
    }));
  }

  async function handleSave() {
    setSaving(true);
    setSaveError(null);
    setFieldErrors({});
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          headline,
          summary,
          industry,
          skills,
          tonePrefs: tone,
          voiceDescription: voiceNotes,
          positioning,
          contentGoals,
          contentStyles,
          targetAudience,
          humanMode,
          postingSchedule,
          postSignature,
          timezone,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        // The profile route answers 400 with per-field reasons when a
        // content-critical field is too thin to generate from. Surface them
        // against the fields rather than as one opaque banner.
        if (data.fieldErrors && typeof data.fieldErrors === "object") {
          setFieldErrors(data.fieldErrors as Record<string, string>);
        }
        throw new Error(data.error || `Save failed (${res.status})`);
      }
      // The saved row's completeness verdict, so the user learns here that
      // generation is still blocked instead of on their next Generate click.
      setProfileGaps(Array.isArray(data.profile?.gaps) ? data.profile.gaps : []);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
      router.refresh();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  }

  // A refused cancel used to stop the spinner and nothing else: the dialog
  // stayed open with no message, and a user could take it as done and be
  // charged next month. Both outcomes are said out loud now.
  async function handleCancelSubscription() {
    setCancelLoading(true);
    try {
      const res = await fetch("/api/subscription/cancel", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setShowCancelConfirm(false);
        // A date only when it is still ahead: in the grace days after a missed
        // renewal it is already past, and a failed renewal is cancelled at once.
        const endAt = sub?.currentPeriodEnd ? new Date(sub.currentPeriodEnd) : null;
        const end = endAt && endAt > new Date() && sub?.status === "active" ? endAt.toLocaleDateString() : null;
        toast(
          end
            ? `Subscription cancelled. You keep access until ${end}, and you will not be charged again.`
            : "Subscription cancelled. You will not be charged again.",
          "success"
        );
        router.refresh();
      } else {
        toast(
          data.error ||
            "We could not cancel your subscription, so it is still active. Please try again, or contact support if it keeps failing.",
          "error"
        );
      }
    } catch {
      toast("Could not reach the server, so nothing was cancelled. Please check your connection and try again.", "error");
    } finally {
      setCancelLoading(false);
    }
  }

  const sub = user?.subscription;
  const subStatus = sub?.displayStatus;
  const now = new Date();
  // Content Pro without a paid row to show: an admin, whom the gates let
  // through whatever the row says. Nothing to renew, cancel or upgrade.
  const proIncluded =
    user?.plan === "pro" && subStatus !== "active" && subStatus !== "cancel_pending";
  // The Free plan with no paid history to explain: a "free" row, or no row yet.
  const onFreePlan = !proIncluded && (!sub || subStatus === "free");

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="pt-1">
        <h1 className="font-display text-[34px] font-bold leading-[1.1] tracking-[-0.03em] text-text">
          Settings
        </h1>
        <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-text-2">
          This is what every post is written from. The more specific these answers are, the less
          your posts read like they could have been written for anybody.
        </p>
      </div>

      <div className="flex gap-8">
        {/* Section index. Eleven cards is more than fits on a screen, so the
            page needs a way to say what it contains and to jump. */}
        <nav className="sticky top-6 hidden h-fit w-[180px] flex-shrink-0 lg:block">
          <p className="eyebrow mb-2 px-3">On this page</p>
          <ul className="space-y-0.5">
            {[
              ["profile", "Your profile"],
              ["tone", "Tone & voice"],
              ["positioning", "Positioning"],
              ["content", "Goals & styles"],
              ["human-mode", "Human mode"],
              ["signature", "Signature"],
              ["schedule", "Posting schedule"],
              ["subscription", "Subscription"],
            ].map(([id, label]) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  className="ring-focus block rounded-control px-3 py-1.5 text-[13px] font-medium text-text-2 transition-colors hover:bg-card-muted hover:text-text"
                >
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>

        <div className="min-w-0 max-w-[880px] flex-1 space-y-5">

      {/* Save error banner */}
      {saveError && (
        <div className="flex items-center gap-3 bg-bad-tint border border-bad/30 text-bad px-4 py-3 rounded-control text-sm">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          {saveError}
        </div>
      )}

      {/* What still blocks content generation, as of the last successful save. */}
      {profileGaps.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-control px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-800 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            Saved - but content generation is still blocked
          </div>
          <ul className="mt-2 space-y-1">
            {profileGaps.map((g) => (
              <li key={g.key} className="text-xs text-amber-700 dark:text-amber-300/90">
                <span className="font-medium">{g.label}:</span> {g.hint}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Profile Overview */}
      <div id="profile" className="scroll-mt-6 card p-6">
        <div className="flex items-center gap-4 mb-6">
          <Avatar src={user?.image} name={user?.name} size={64} />
          <div className="min-w-0 flex-1">
            <h2 className="font-display text-[17px] font-bold tracking-[-0.02em] text-text">{user?.name}</h2>
            <p className="text-sm text-text-2 break-all sm:break-normal">{user?.email}</p>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              <span className="text-xs bg-brand/10 text-brand px-2 py-0.5 rounded-full inline-block">
                LinkedIn Connected
              </span>
              {tokenStatus && (
                tokenStatus.isExpired ? (
                  <span className="text-xs bg-bad-tint text-bad px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3" />
                    Token expired - sign out &amp; sign in to reconnect
                  </span>
                ) : tokenStatus.expiresInDays !== null && tokenStatus.expiresInDays <= 14 ? (
                  <span className="text-xs bg-warn-tint text-warn px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                    <RefreshCw className="w-3 h-3" />
                    Token expires in {tokenStatus.expiresInDays} days
                    {tokenStatus.refreshable && " (auto-refresh enabled)"}
                  </span>
                ) : tokenStatus.expiresInDays !== null ? (
                  <span className="text-xs bg-ok-tint text-ok px-2 py-0.5 rounded-full inline-block">
                    Token valid ({tokenStatus.expiresInDays} days)
                  </span>
                ) : null
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <label className="block text-sm font-medium text-text mb-1">
              Professional Headline
            </label>
            <input
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              placeholder="e.g. Senior Product Manager at Acme - I help B2B teams ship faster"
              className="w-full px-4 py-2.5 border border-edge rounded-control text-sm focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand bg-card dark:text-white"
            />
            <FieldNote
              error={fieldErrors.headline}
              count={headline.trim().length}
              min={MIN_HEADLINE_CHARS}
              hint="Say what you do and who you do it for."
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-text mb-1">Industry</label>
            <select
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              className="select-field w-full pl-4 pr-11 py-2.5 border border-edge rounded-control text-sm focus:outline-none focus:ring-2 focus:ring-brand/25 bg-card dark:text-white"
            >
              <option value="">Select industry</option>
              {INDUSTRIES.map((ind) => (
                <option key={ind} value={ind}>{ind}</option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-sm font-medium text-text mb-1">
              Professional Summary
            </label>
            <textarea
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              rows={5}
              placeholder="e.g. I've spent 9 years in B2B SaaS product, the last 4 leading a 12-person team. I've shipped three platform rewrites and killed two of my own features. Most teams I meet over-index on roadmap theatre and under-invest in talking to churned customers..."
              className="w-full px-4 py-2.5 border border-edge rounded-control text-sm resize-none focus:outline-none focus:ring-2 focus:ring-brand/25 bg-card dark:text-white"
            />
            <FieldNote
              error={fieldErrors.summary}
              count={summary.trim().length}
              min={MIN_SUMMARY_CHARS}
              hint="The single biggest driver of how personal your posts read."
            />
          </div>
        </div>

        {/* Skills */}
        <div className="mt-4">
          <label className="block text-sm font-medium text-text mb-2">Skills & Topics</label>
          <div className="flex gap-2 mb-3">
            <input
              value={skillInput}
              onChange={(e) => setSkillInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addSkill())}
              placeholder="Add a skill or topic..."
              className="min-w-0 flex-1 px-4 py-2 border border-edge rounded-control text-sm focus:outline-none focus:ring-2 focus:ring-brand/25 bg-card dark:text-white"
            />
            <button
              onClick={addSkill}
              className="flex items-center gap-1 px-4 py-2 border border-edge rounded-control text-sm hover:bg-card-muted transition-colors"
            >
              <Plus className="w-4 h-4" />
              Add
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {skills.map((skill) => (
              <span key={skill} className="flex items-center gap-1 text-sm px-3 py-1 bg-brand-tint text-brand rounded-full">
                {skill}
                <button onClick={() => removeSkill(skill)} className="hover:text-brand-hover">
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
          <FieldNote
            error={fieldErrors.skills}
            count={skills.length}
            min={MIN_SKILLS}
            hint="These become your weekly content pillars - be specific."
          />
        </div>
      </div>

      {/* Tone & Voice */}
      <div id="tone" className="scroll-mt-6 card p-6">
        <h2 className="mb-4 font-display text-[17px] font-bold tracking-[-0.02em] text-text">Tone & Voice</h2>
        <div className="grid grid-cols-2 gap-3">
          {TONES.map((t) => (
            <button
              key={t.value}
              onClick={() => setTone(t.value)}
              className={cn(
                "p-4 rounded-control border-2 text-left transition-all",
                tone === t.value
                  ? "border-brand bg-brand-tint"
                  : "border-edge hover:border-brand-edge"
              )}
            >
              <p className={cn("font-medium text-sm", tone === t.value ? "text-brand" : "text-text")}>
                {t.label}
              </p>
              <p className="text-xs text-text-2 mt-0.5">{t.desc}</p>
            </button>
          ))}
        </div>
      </div>

      {/* Content Positioning */}
      <div id="positioning" className="scroll-mt-6 card p-6">
        <h2 className="font-display text-[17px] font-bold tracking-[-0.02em] text-text">Content Positioning</h2>
        <p className="text-sm text-text-2 mb-4">How you want to show up on LinkedIn</p>
        <div className="space-y-2">
          {POSITIONING_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              onClick={() => setPositioning(opt.value)}
              className={cn(
                "w-full flex items-center gap-3 p-3 rounded-control border-2 text-left transition-all",
                positioning === opt.value
                  ? "border-brand bg-brand-tint"
                  : "border-edge hover:border-brand-edge"
              )}
            >
              <div className="flex-1">
                <p className={cn("font-medium text-sm", positioning === opt.value ? "text-brand" : "text-text")}>
                  {opt.value}
                </p>
                <p className="text-xs text-text-2">{opt.desc}</p>
              </div>
              {positioning === opt.value && <CheckCircle className="w-4 h-4 text-brand flex-shrink-0" />}
            </button>
          ))}
        </div>
      </div>

      {/* Content Goals & Styles */}
      <div id="content" className="scroll-mt-6 card p-6 space-y-6">
        <div>
          <h2 className="font-display text-[17px] font-bold tracking-[-0.02em] text-text">LinkedIn Goals</h2>
          <div className="mt-3">
            <ChipMultiSelect
              options={CONTENT_GOALS}
              value={contentGoals}
              onChange={setContentGoals}
              accent="blue"
              inputId="settings-custom-goal"
              addPlaceholder="Add your own goal..."
            />
          </div>
        </div>

        <div>
          <h2 className="font-display text-[17px] font-bold tracking-[-0.02em] text-text">Content Styles</h2>
          <p className="text-sm text-text-2">The types of content that resonate with you</p>
          <div className="mt-3">
            <ChipMultiSelect
              options={CONTENT_STYLES}
              value={contentStyles}
              onChange={setContentStyles}
              accent="indigo"
              inputId="settings-custom-style"
              addPlaceholder="Add a style in your own words..."
            />
          </div>
          <FieldNote
            error={fieldErrors.contentStyles}
            count={contentStyles.length}
            min={MIN_CONTENT_STYLES}
            hint="Each post in a batch uses a different style, so fewer than three makes them all read the same."
          />
        </div>

        <div>
          <h2 className="font-display text-[17px] font-bold tracking-[-0.02em] text-text">Target Audience</h2>
          <textarea
            value={targetAudience}
            onChange={(e) => setTargetAudience(e.target.value.slice(0, MAX_AUDIENCE_CHARS))}
            rows={4}
            placeholder="e.g. Seed-stage B2B SaaS founders with 5-20 employees. Their biggest challenge right now: they keep shipping features nobody asked for and churn is climbing. What they actually want: a repeatable way to decide what to build next without guessing."
            className="w-full mt-2 px-4 py-2.5 border border-edge rounded-control text-sm resize-none focus:outline-none focus:ring-2 focus:ring-brand/25 bg-card dark:text-white"
          />
          <FieldNote
            error={fieldErrors.targetAudience}
            count={targetAudience.trim().length}
            min={MIN_AUDIENCE_CHARS}
            max={MAX_AUDIENCE_CHARS}
            hint="Who they are, what they are stuck on, and what they want."
          />
        </div>
      </div>

      {/* Human Mode */}
      <div id="human-mode" className="scroll-mt-6 card p-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-[17px] font-bold tracking-[-0.02em] text-text">Human Mode (Global Default)</h2>
            <p className="text-sm text-text-2 mt-1">
              Makes AI-generated content sound more naturally human - slight variations in style
              and phrasing that make posts less detectable as AI-generated.
            </p>
          </div>
          <button
            onClick={() => setHumanMode(!humanMode)}
            className={cn(
              "relative w-14 h-7 rounded-full transition-colors flex-shrink-0 ml-6",
              humanMode ? "bg-brand" : "bg-edge"
            )}
          >
            <span
              className={cn(
                "absolute top-1 left-1 h-5 w-5 rounded-full bg-white shadow transition-transform",
                humanMode ? "translate-x-7" : "translate-x-0"
              )}
            />
          </button>
        </div>
        <p className="text-xs text-text-3 mt-3">
          {humanMode
            ? "Human Mode is ON - all generated posts will include natural writing variations"
            : "Human Mode is OFF - clean, polished AI output (can be toggled per-post)"}
        </p>
      </div>

      {/* Post Signature */}
      <div id="signature" className="scroll-mt-6 card p-6">
        <h2 className="font-display text-[17px] font-bold tracking-[-0.02em] text-text">Post Signature</h2>
        <p className="text-sm text-text-2 mb-3">
          This text is automatically appended to every post when published to LinkedIn.
          Use it for a consistent sign-off, tagline, or call-to-action.
        </p>
        <textarea
          value={postSignature}
          onChange={(e) => setPostSignature(e.target.value)}
          rows={3}
          placeholder={`e.g.\n\nFollow me for more insights on [topic].\nBook a free call: https://calendly.com/yourname`}
          className="w-full px-4 py-2.5 border border-edge rounded-control text-sm resize-none focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand bg-card dark:text-white"
        />
        <p className="text-xs text-text-3 mt-1 text-right">{postSignature.length} chars</p>
      </div>

      {/* Posting Schedule */}
      <div id="schedule" className="scroll-mt-6 card p-6">
        <h2 className="font-display text-[17px] font-bold tracking-[-0.02em] text-text">Posting Schedule</h2>
        <p className="text-sm text-text-2 mb-4">
          Posts set to &quot;Ready&quot; will auto-publish to LinkedIn at these times
        </p>

        <div className="flex flex-wrap gap-2 mb-4">
          {DAYS_OF_WEEK.map((day) => (
            <button
              key={day}
              onClick={() => toggleDay(day)}
              className={cn(
                "px-4 py-2 rounded-control text-sm font-medium border-2 transition-all",
                postingSchedule.days.includes(day)
                  ? "border-brand bg-brand-tint text-brand"
                  : "border-edge text-text-2 hover:border-brand-edge hover:text-text"
              )}
            >
              {day.slice(0, 3)}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-4 flex-wrap">
          <label className="text-sm font-medium text-text">Posting time:</label>
          <input
            type="time"
            value={postingSchedule.time}
            onChange={(e) => setPostingSchedule((s) => ({ ...s, time: e.target.value }))}
            className="px-3 py-2 border border-edge rounded-control text-sm focus:outline-none focus:ring-2 focus:ring-brand/25 bg-card dark:text-white"
          />
          <p className="text-xs text-text-3">{timezone.replace(/_/g, " ")}</p>
        </div>

        {/* Timezone with search */}
        <TimezoneSelect value={timezone} onChange={setTimezone} />
      </div>

      {/* Subscription */}
      <div id="subscription" className="scroll-mt-6 card p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 sm:flex-nowrap sm:gap-0">
          <div>
            <h2 className="flex items-center gap-2 font-display text-[17px] font-bold tracking-[-0.02em] text-text">
              <CreditCard className="w-5 h-5 text-text-3" />
              Subscription
            </h2>
            {proIncluded ? (
              <div className="mt-2 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-ok-tint text-ok">
                    Content Pro
                  </span>
                </div>
                <p className="text-xs text-text-2">
                  Content Pro is included with this account.
                </p>
              </div>
            ) : onFreePlan || !sub ? (
              <div className="mt-2 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-card-muted text-text-2">
                    Free plan
                  </span>
                </div>
                <p className="text-xs text-text-2">
                  30 AI-written text posts every 30 days, with scheduling and auto-posting to LinkedIn.
                </p>
              </div>
            ) : (
              <div className="mt-2 space-y-1">
                <div className="flex items-center gap-2">
                  <span className={cn(
                    "text-xs px-2 py-0.5 rounded-full font-medium",
                    subStatus === "active" ? "bg-ok-tint text-ok" :
                    "bg-bad-tint text-bad"
                  )}>
                    {subStatus === "active"
                      ? `Active - ${sub.currency === "USD" ? "$19" : "\u20B91,299"}/month`
                      : subStatus === "expired"
                      ? "Plan expired"
                      : STATUS_LABEL[sub.status] ?? sub.status}
                  </span>
                </div>
                {sub.currentPeriodEnd && subStatus === "active" && (
                  <p className="text-xs text-text-2">
                    Renews {localDate(sub.currentPeriodEnd)}
                  </p>
                )}
                {subStatus === "cancel_pending" && sub.currentPeriodEnd && new Date(sub.currentPeriodEnd) > now && (
                  <p className="text-xs text-text-2">
                    You keep access until {localDate(sub.currentPeriodEnd)}
                  </p>
                )}
                {subStatus === "expired" && sub.currentPeriodEnd && (
                  <p className="text-xs text-text-2">
                    Ended {localDate(sub.currentPeriodEnd)} - renew to get Content Pro back
                  </p>
                )}
                {/* Why the Content Pro features stopped, and that the account
                    still works: it is on the Free plan meanwhile. */}
                {(subStatus === "expired" || subStatus === "canceled") && (
                  <p className="text-xs text-text-2">
                    Your account is on the Free plan now.
                  </p>
                )}
                {(subStatus === "past_due" || subStatus === "unpaid") && (
                  <p className="text-xs text-text-2">
                    Your account is on the Free plan until the payment goes through.
                  </p>
                )}
              </div>
            )}
          </div>

          {sub?.razorpaySubscriptionId && subStatus === "active" ? (
            <div className="relative">
              <button
                onClick={() => setShowCancelConfirm(true)}
                className="flex items-center gap-2 text-sm px-4 py-2 border border-bad/30 text-bad rounded-control hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
              >
                Cancel Subscription
              </button>
              {showCancelConfirm && (
                <div className="absolute left-0 top-full mt-2 w-72 max-w-[calc(100vw-2rem)] bg-card rounded-control shadow-lift-lg z-20 p-4 sm:left-auto sm:right-0">
                  <div className="flex items-start gap-2 mb-3">
                    <AlertTriangle className="w-5 h-5 text-amber-500 flex-shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-medium text-text">Cancel subscription?</p>
                      <p className="text-xs text-text-2 mt-1">
                        Your access will continue until the end of the current billing period.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleCancelSubscription}
                      disabled={cancelLoading}
                      className="flex-1 py-2 text-xs font-semibold bg-bad text-white rounded-control hover:bg-red-700 transition-colors disabled:opacity-70 flex items-center justify-center gap-1"
                    >
                      {cancelLoading && <Loader2 className="w-3 h-3 animate-spin" />}
                      Yes, Cancel
                    </button>
                    <button
                      onClick={() => setShowCancelConfirm(false)}
                      className="flex-1 py-2 text-xs font-semibold border border-edge text-text rounded-control hover:bg-card-muted transition-colors"
                    >
                      Keep Plan
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : proIncluded ? null : subStatus !== "active" ? (
            <a
              href="/subscribe"
              className="flex items-center gap-2 text-sm px-4 py-2 bg-brand text-white rounded-control hover:bg-brand-hover transition-colors"
            >
              {onFreePlan
                ? "Upgrade to Content Pro"
                : subStatus === "expired"
                ? "Renew Plan"
                : "Subscribe Now"}
            </a>
          ) : null}
        </div>

        {/* Invoice History */}
        {sub?.razorpaySubscriptionId && (
          <div className="mt-6 pt-6 border-t border-edge-soft">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-text">
                Invoice History
              </h3>
              {!invoicesLoaded && !invoicesLoading && (
                <button
                  onClick={loadInvoices}
                  className="text-sm text-brand hover:underline"
                >
                  Load Invoices
                </button>
              )}
            </div>
            {invoicesLoading && (
              <div className="flex items-center gap-2 text-sm text-text-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                Loading invoices...
              </div>
            )}
            {invoicesLoaded && invoices.length === 0 && (
              <p className="text-sm text-text-2">
                No invoices found yet.
              </p>
            )}
            {invoices.length > 0 && (
              <div className="space-y-2">
                {invoices.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between text-sm py-2.5 px-3 rounded-control bg-card-muted"
                  >
                    <span className="text-text-2 min-w-[90px]">
                      {inv.date
                        ? new Date(inv.date).toLocaleDateString()
                        : "-"}
                    </span>
                    <span className="text-text font-medium">
                      {inv.currency === "USD" ? "$" : "₹"}
                      {inv.amount}
                    </span>
                    <span
                      className={cn(
                        "text-xs px-2 py-0.5 rounded-full font-medium",
                        inv.status === "captured"
                          ? "bg-ok-tint text-ok"
                          : inv.status === "authorized"
                            ? "bg-brand-tint text-brand"
                            : "bg-card-muted text-text-2"
                      )}
                    >
                      {inv.status === "captured" ? "Paid" : inv.status}
                    </span>
                    {inv.method && (
                      <span className="text-xs text-text-3 capitalize">
                        {inv.method}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Save, pinned to the bottom of the scroll area. The control that
          commits your work should not scroll away from the work. */}
      <div className="sticky bottom-0 -mx-1 border-t border-edge bg-field/92 px-1 py-3 backdrop-blur-md">
        <button
          onClick={handleSave}
          disabled={saving}
          className="btn-brand ring-focus flex h-12 w-full items-center justify-center gap-2 rounded-control text-[14.5px] font-semibold disabled:cursor-not-allowed"
        >
          {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : saved ? <CheckCircle className="h-5 w-5" /> : <Save className="h-5 w-5" />}
          {saved ? "All changes saved" : "Save all settings"}
        </button>
      </div>

      {/* Erasure (DPDP s.12(3)). Last on the page, visually separated, and
          high-friction by design - it is irreversible. */}
      <DeleteAccountSection />
        </div>

        {/* Profile strength. An incomplete profile blocks generation outright,
            so the page that fixes it should say what is missing. */}
        <aside className="sticky top-6 hidden h-fit w-[300px] flex-shrink-0 xl:block">
          <div className="card p-5">
            <p className="eyebrow">Profile strength</p>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="font-display text-[30px] font-bold leading-none tracking-[-0.03em] text-text">
                {ready}
              </span>
              <span className="text-[14px] text-text-2">of {checks.length} ready</span>
            </div>

            <div className="mt-3 flex gap-1" aria-hidden>
              {checks.map((c, i) => (
                <span
                  key={i}
                  className={cn(
                    "h-1.5 flex-1 rounded-full transition-colors",
                    c.ok ? "bg-ok" : "bg-edge"
                  )}
                />
              ))}
            </div>

            <p className="mt-3 text-[13px] leading-relaxed text-text-2">
              {allReady
                ? "Every field the AI writes from is filled in. Generation is unblocked."
                : "Generation stays blocked until each of these is filled in."}
            </p>

            <ul className="mt-4 space-y-0.5 border-t border-edge pt-3">
              {checks.map((c, i) => (
                <li key={i}>
                  <a
                    href={`#${c.id}`}
                    className="ring-focus -mx-2 flex items-center gap-2.5 rounded-control px-2 py-1.5 transition-colors hover:bg-card-muted"
                  >
                    {c.ok ? (
                      <CheckCircle className="h-4 w-4 flex-shrink-0 text-ok" />
                    ) : (
                      <Circle className="h-4 w-4 flex-shrink-0 text-text-3" />
                    )}
                    <span
                      className={cn(
                        "text-[13.5px] font-medium",
                        c.ok ? "text-text-2" : "text-text"
                      )}
                    >
                      {c.label}
                    </span>
                    {!c.ok && (
                      <span className="ml-auto text-[12px] font-medium text-warn">needed</span>
                    )}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}

// ── Searchable Timezone Picker ──────────────────────────────────────────────

function TimezoneSelect({ value, onChange }: { value: string; onChange: (tz: string) => void }) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);

  const allTimezones = Intl.supportedValuesOf("timeZone");
  const filtered = search
    ? allTimezones.filter((tz) => tz.toLowerCase().replace(/_/g, " ").includes(search.toLowerCase()))
    : allTimezones;

  return (
    <div className="mt-4 relative">
      <label className="text-sm font-medium text-text mb-1 block">Timezone</label>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full px-3 py-2 border border-edge rounded-control text-sm text-left focus:outline-none focus:ring-2 focus:ring-brand/25 bg-card dark:text-white flex items-center justify-between"
      >
        <span>{value.replace(/_/g, " ")}</span>
        <ChevronDown className="w-4 h-4 text-text-3" />
      </button>

      {open && (
        <div className="absolute z-50 mt-1 w-full bg-white dark:bg-[#0D131F] border border-edge rounded-control shadow-lift-lg max-h-64 overflow-hidden flex flex-col">
          <div className="p-2 border-b border-edge-soft">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search timezone..."
              autoFocus
              className="w-full px-3 py-2 text-sm border border-edge rounded-control focus:outline-none focus:ring-2 focus:ring-brand/25 bg-card dark:text-white"
            />
          </div>
          <div className="overflow-y-auto max-h-48">
            {filtered.length === 0 ? (
              <p className="text-sm text-text-3 p-3 text-center">No matches</p>
            ) : (
              filtered.map((tz) => (
                <button
                  key={tz}
                  onClick={() => { onChange(tz); setOpen(false); setSearch(""); }}
                  className={cn(
                    "w-full text-left px-3 py-2 text-sm hover:bg-brand-tint transition-colors",
                    tz === value ? "bg-brand-tint text-brand font-medium" : "text-text"
                  )}
                >
                  {tz.replace(/_/g, " ")}
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Click outside to close */}
      {open && (
        <div className="fixed inset-0 z-40" onClick={() => { setOpen(false); setSearch(""); }} />
      )}

      <p className="text-xs text-text-3 mt-1">
        Posts will be scheduled and auto-published in this timezone
      </p>
    </div>
  );
}
