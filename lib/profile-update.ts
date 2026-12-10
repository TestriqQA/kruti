import {
  resolveToneKey,
  isTemplateAudience,
  sanitizeStringList,
  sanitizeProfileText,
  MIN_HEADLINE_CHARS,
  MIN_SUMMARY_CHARS,
  MIN_AUDIENCE_CHARS,
  MIN_SKILLS,
  MIN_CONTENT_STYLES,
  MAX_AUDIENCE_CHARS,
  MAX_HEADLINE_CHARS,
  MAX_SUMMARY_CHARS,
  MAX_INDUSTRY_CHARS,
  MAX_POSITIONING_CHARS,
  MAX_SKILLS,
  MAX_SKILL_CHARS,
  MAX_LIST_ITEMS,
  MAX_LIST_ITEM_CHARS,
  MAX_NAME_CHARS,
  MAX_VOICE_DESCRIPTION_CHARS,
  MAX_POST_SIGNATURE_CHARS,
} from "@/lib/profile-completeness";
import { parsePostingSchedule, DEFAULT_POSTING_SCHEDULE } from "@/lib/posting-schedule";
import { DAY_NAME_TO_JS_DAY } from "@/lib/timezone";
import { safeJsonParse } from "@/lib/utils";

/**
 * Partial profile updates (Settings), for every client.
 *
 * The website's PATCH /api/profile and the app's PATCH /api/mobile/profile
 * write the same columns, and every one of those columns ends up in
 * buildProfileContext() - i.e. in every AI prompt. The mobile route used to
 * write them raw: no length caps, no minimums, any tone string, any schedule.
 * So a profile the web would refuse could be saved from the app, and an
 * oversized payload inflated every generation call afterwards. Both routes now
 * go through buildProfileUpdate(); the app only adds a name-mapping layer.
 *
 * Pure (no prisma) so it can be reasoned about without a database. The caller
 * reads whatever "current" values it needs and does the write.
 */

export interface ProfileUpdate {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data: Record<string, any>;
  /** Field-level problems, keyed by the field name the CLIENT sent. */
  fieldErrors: Record<string, string>;
}

/**
 * The website's field rules, moved here verbatim from app/api/profile/route.ts.
 *
 * Validation is deliberately NARROWER than the onboarding route's. This is a
 * partial update - Settings may PATCH only `postSignature` - so rejecting the
 * whole request because an untouched field is thin would make the page
 * unusable. Instead each content-critical field is checked only when it is
 * actually being written, and CLEARING one (empty string / null) stays allowed:
 * the user may want to redo it, and the generation preflight will stop them
 * publishing generic content in the meantime.
 *
 * Uses the `"field" in body` pattern so an explicit null clears a column.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function buildProfileUpdate(body: any, opts: { enforceMinimums?: boolean } = {}): ProfileUpdate {
  // Minimum lengths are the website's form rules. The app saves its whole
  // Settings form at once and its source is not in this repo, so a thin field
  // echoed back unchanged would refuse an unrelated edit. For the app only the
  // caps and formats apply; completeness is still enforced where it matters,
  // by checkProfileReady() on every AI route.
  const enforceMin = opts.enforceMinimums !== false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const updateData: Record<string, any> = {};
  const fieldErrors: Record<string, string> = {};

  if ("headline" in body) {
    const v = sanitizeProfileText(body.headline, MAX_HEADLINE_CHARS);
    if (enforceMin && v && v.length < MIN_HEADLINE_CHARS) {
      fieldErrors.headline = `Use at least ${MIN_HEADLINE_CHARS} characters - say what you do and who for.`;
    }
    updateData.headline = v || null;
  }

  if ("summary" in body) {
    const v = sanitizeProfileText(body.summary, MAX_SUMMARY_CHARS);
    if (enforceMin && v && v.length < MIN_SUMMARY_CHARS) {
      fieldErrors.summary = `Use at least ${MIN_SUMMARY_CHARS} characters. This is the biggest driver of how personal your posts read.`;
    }
    updateData.summary = v || null;
  }

  if ("industry" in body) {
    updateData.industry = sanitizeProfileText(body.industry, MAX_INDUSTRY_CHARS) || null;
  }

  if ("positioning" in body) {
    updateData.positioning = sanitizeProfileText(body.positioning, MAX_POSITIONING_CHARS) || null;
  }

  if ("targetAudience" in body) {
    const v = sanitizeProfileText(body.targetAudience, MAX_AUDIENCE_CHARS);
    if (enforceMin && v && v.length < MIN_AUDIENCE_CHARS) {
      fieldErrors.targetAudience = `Use at least ${MIN_AUDIENCE_CHARS} characters - who they are, what they are stuck on, and what they want.`;
    } else if (v && isTemplateAudience(v)) {
      fieldErrors.targetAudience =
        "This is the auto-generated description, which is identical for everyone in your industry. Rewrite it in your own words.";
    }
    updateData.targetAudience = v || null;
  }

  if ("skills" in body) {
    const v = sanitizeStringList(body.skills, MAX_SKILLS, MAX_SKILL_CHARS);
    if (enforceMin && v.length > 0 && v.length < MIN_SKILLS) {
      fieldErrors.skills = `Add at least ${MIN_SKILLS} skills - they become your weekly content pillars.`;
    }
    updateData.skills = v.length > 0 ? JSON.stringify(v) : null;
  }

  if ("contentGoals" in body) {
    const v = sanitizeStringList(body.contentGoals, MAX_LIST_ITEMS, MAX_LIST_ITEM_CHARS);
    updateData.contentGoals = v.length > 0 ? JSON.stringify(v) : null;
  }

  if ("contentStyles" in body) {
    const v = sanitizeStringList(body.contentStyles, MAX_LIST_ITEMS, MAX_LIST_ITEM_CHARS);
    if (enforceMin && v.length > 0 && v.length < MIN_CONTENT_STYLES) {
      fieldErrors.contentStyles = `Choose at least ${MIN_CONTENT_STYLES} styles, otherwise every post in a batch reads the same.`;
    }
    updateData.contentStyles = v.length > 0 ? JSON.stringify(v) : null;
  }

  if ("tonePrefs" in body) {
    // Normalise to a known key so resolveTone() in lib/linkedin.ts can turn it
    // into voice guidance. An unrecognised tone silently fell back to a flat
    // generic voice before, which is indistinguishable from having no tone.
    const key = resolveToneKey(typeof body.tonePrefs === "string" ? body.tonePrefs : null);
    if (body.tonePrefs && !key) {
      fieldErrors.tonePrefs = "Pick one of the listed tones.";
    }
    updateData.tonePrefs = key ? JSON.stringify(key) : null;
  }

  if ("humanMode" in body) updateData.humanMode = Boolean(body.humanMode);
  if ("postingSchedule" in body) {
    updateData.postingSchedule = body.postingSchedule ? JSON.stringify(body.postingSchedule) : null;
  }
  if ("postSignature" in body) {
    updateData.postSignature = typeof body.postSignature === "string" ? body.postSignature : null;
  }
  if ("timezone" in body) {
    // Validate IANA timezone string
    try {
      Intl.DateTimeFormat(undefined, { timeZone: body.timezone });
      updateData.timezone = body.timezone;
    } catch {
      updateData.timezone = "Asia/Kolkata";
    }
  }

  return { data: updateData, fieldErrors };
}

// ── The app's Settings screen ────────────────────────────────────────────────

/**
 * Read a stored tonePrefs value into the app's two fields.
 *
 * Three shapes exist in the table: the canonical bare key (`"professional"`,
 * written by the website and onboarding), `{ tone, voice }` (written here when
 * the app sends voice notes), and a legacy `["Professional", "notes"]` array the
 * old mobile route wrote. The array shape never resolved to a tone in
 * resolveToneKey(), so it is read here and rewritten canonically on next save.
 */
export function readStoredTone(tonePrefs: string | null | undefined): {
  key: string | null;
  voice: string;
} {
  const parsed = safeJsonParse<unknown>(tonePrefs, null);
  if (Array.isArray(parsed)) {
    const [first, ...rest] = parsed;
    return {
      key: resolveToneKey(typeof first === "string" ? first : null),
      voice: rest.filter((v): v is string => typeof v === "string").join(", "),
    };
  }
  const voice =
    parsed && typeof parsed === "object" && typeof (parsed as { voice?: unknown }).voice === "string"
      ? ((parsed as { voice: string }).voice)
      : "";
  return { key: resolveToneKey(tonePrefs), voice };
}

/**
 * The canonical stored shape. A bare key when there are no voice notes - byte
 * for byte what the website writes, so every existing reader keeps working -
 * and `{ tone, voice }` only when there are; resolveToneKey() and resolveTone()
 * both read that object shape.
 */
function encodeTonePrefs(key: string | null, voice: string): string | null {
  if (voice) return JSON.stringify(key ? { tone: key, voice } : { voice });
  return key ? JSON.stringify(key) : null;
}

/** "professional" -> "Professional", the label the app's tone picker shows. */
export function toneLabel(key: string): string {
  return key.charAt(0).toUpperCase() + key.slice(1);
}

/** The app sends lists as arrays, but older builds sent comma-separated text. */
function toList(v: unknown): unknown {
  if (typeof v === "string") return v.split(",");
  return v;
}

/**
 * Join multi-select roles into the single `positioning` column without cutting
 * a role in half at MAX_POSITIONING_CHARS - whole roles that fit, in order.
 */
function joinRolesWithinCap(roles: unknown[]): string {
  let out = "";
  for (const r of roles) {
    if (typeof r !== "string" || !r.trim()) continue;
    const next = out ? `${out}, ${r.trim()}` : r.trim();
    if (next.length > MAX_POSITIONING_CHARS) break;
    out = next;
  }
  return out;
}

/** App field name for each column the shared rules may report on. */
const MOBILE_ERROR_KEY: Record<string, string> = {
  summary: "bio",
  contentGoals: "goals",
  tonePrefs: "tone",
};

// Full names and the 3-letter forms ("mon"), case-insensitive, all mapped to
// the stored spelling. The old route stored whatever the app sent, so an app
// build with short day chips must keep saving - the name is normalised here
// instead of the whole profile save being refused.
const DAY_BY_LOWERCASE = new Map(
  Object.keys(DAY_NAME_TO_JS_DAY).flatMap((d) => [
    [d.toLowerCase(), d] as const,
    [d.slice(0, 3).toLowerCase(), d] as const,
  ]),
);

/** Does this app payload need the stored tone / schedule to merge into? */
export function mobileUpdateNeedsCurrent(body: Record<string, unknown>): boolean {
  return ["tone", "voiceDescription", "postingDays", "postingTime"].some((k) => k in body);
}

/**
 * The app's Settings payload -> the same validated column writes the website
 * produces.
 *
 * Name mapping: bio -> summary, goals -> contentGoals, positioningRoles (or the
 * free-text contentPillars) -> positioning, tone + voiceDescription -> tonePrefs,
 * postingDays + postingTime -> postingSchedule. Every mapped field then goes
 * through buildProfileUpdate(), so the two surfaces cannot drift.
 *
 * `current` is only needed when the payload touches tone or schedule (see
 * mobileUpdateNeedsCurrent): the app may send just one half of a pair, and the
 * other half must be kept rather than wiped.
 */
export function buildMobileProfileUpdate(
  body: Record<string, unknown>,
  current: { tonePrefs?: string | null; postingSchedule?: string | null } | null,
): ProfileUpdate {
  const shared: Record<string, unknown> = {};
  if ("headline" in body) shared.headline = body.headline;
  if ("bio" in body) shared.summary = body.bio;
  if ("industry" in body) shared.industry = body.industry;
  if ("targetAudience" in body) shared.targetAudience = body.targetAudience;
  if ("skills" in body) shared.skills = toList(body.skills);
  if ("goals" in body) shared.contentGoals = toList(body.goals);
  if ("contentStyles" in body) shared.contentStyles = toList(body.contentStyles);
  // Roles (multi-select) take priority; free-text pillars are the fallback.
  if ("positioningRoles" in body) {
    shared.positioning = Array.isArray(body.positioningRoles)
      ? joinRolesWithinCap(body.positioningRoles)
      : body.positioningRoles;
  } else if ("contentPillars" in body) {
    shared.positioning = body.contentPillars;
  }
  if ("timezone" in body) shared.timezone = body.timezone;

  const { data, fieldErrors: sharedErrors } = buildProfileUpdate(shared, { enforceMinimums: false });
  const fieldErrors: Record<string, string> = {};
  for (const [k, msg] of Object.entries(sharedErrors)) {
    fieldErrors[MOBILE_ERROR_KEY[k] ?? k] = msg;
  }

  if ("name" in body) data.name = sanitizeProfileText(body.name, MAX_NAME_CHARS) || null;

  // The app's own semantics: only a literal true turns Human Mode on.
  if ("humanMode" in body) data.humanMode = body.humanMode === true;

  if ("postSignature" in body) {
    data.postSignature =
      typeof body.postSignature === "string"
        ? body.postSignature.slice(0, MAX_POST_SIGNATURE_CHARS)
        : null;
  }

  if ("tone" in body || "voiceDescription" in body) {
    const stored = readStoredTone(current?.tonePrefs);
    let key = stored.key;
    let voice = stored.voice.slice(0, MAX_VOICE_DESCRIPTION_CHARS);
    if ("tone" in body) {
      const raw = typeof body.tone === "string" ? body.tone.trim() : "";
      key = resolveToneKey(raw || null);
      if (raw && !key) fieldErrors.tone = "Pick one of the listed tones.";
    }
    if ("voiceDescription" in body) {
      voice = sanitizeProfileText(body.voiceDescription, MAX_VOICE_DESCRIPTION_CHARS);
    }
    data.tonePrefs = encodeTonePrefs(key, voice);
  }

  if ("postingDays" in body || "postingTime" in body) {
    const stored = parsePostingSchedule(current?.postingSchedule);
    let days = stored.days;
    let time = stored.time;

    if ("postingDays" in body) {
      const raw = body.postingDays == null ? [] : body.postingDays;
      const picked: string[] = [];
      let invalid = !Array.isArray(raw);
      for (const d of Array.isArray(raw) ? raw : []) {
        const name = typeof d === "string" ? DAY_BY_LOWERCASE.get(d.trim().toLowerCase()) : undefined;
        if (!name) invalid = true;
        else if (!picked.includes(name)) picked.push(name);
      }
      // A misspelt day was silently dropped by the scheduler before, so posts
      // simply never landed on it. Refusing tells the user at save time.
      if (invalid) fieldErrors.postingDays = "Use day names, for example Monday.";
      days = picked;
    }

    if ("postingTime" in body) {
      const raw = typeof body.postingTime === "string" ? body.postingTime.trim() : "";
      const m = /^(\d{1,2}):(\d{2})$/.exec(raw);
      if (!raw) {
        time = DEFAULT_POSTING_SCHEDULE.time;
      } else if (m && Number(m[1]) <= 23 && Number(m[2]) <= 59) {
        time = `${m[1].padStart(2, "0")}:${m[2]}`;
      } else {
        fieldErrors.postingTime = "Use a 24-hour time, for example 09:00.";
      }
    }

    // Through the same parser every consumer reads with, so what is stored is
    // exactly what the scheduler will use (an empty day list becomes the
    // default schedule here instead of at read time).
    data.postingSchedule = JSON.stringify(parsePostingSchedule(JSON.stringify({ days, time })));
  }

  return { data, fieldErrors };
}
