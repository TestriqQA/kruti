/**
 * The public contact form: its fields, limits and validation.
 *
 * Client-safe on purpose (no server imports): the form component and the API
 * route both import this, so the browser and the server can never disagree on
 * what a valid message is. The server result is the one that counts.
 */

export const CONTACT_TOPICS = [
  { id: "general", label: "General question" },
  { id: "account", label: "My account or sign-in" },
  { id: "billing", label: "Billing, refunds or cancellation" },
  { id: "bug", label: "Something is not working" },
  { id: "feedback", label: "Feedback or a feature idea" },
  { id: "partnership", label: "Partnership or press" },
] as const;

export type ContactTopicId = (typeof CONTACT_TOPICS)[number]["id"];

export const CONTACT_LIMITS = {
  nameMin: 2,
  nameMax: 80,
  emailMax: 254,
  messageMin: 10,
  messageMax: 2000,
} as const;

export interface ContactInput {
  name: string;
  email: string;
  topic: ContactTopicId;
  message: string;
}

export type ContactField = keyof ContactInput;
export type ContactErrors = Partial<Record<ContactField, string>>;

// One plain address and nothing else. This value becomes the Reply-To header
// of the email we send ourselves, so it is stricter than "looks like an email":
// ASCII only, no spaces, commas, semicolons, colons, quotes, brackets or angle
// brackets (anything a mail system could read as a second address or a display
// name), a dot in the domain, and the usual 64-character local part.
// Internationalised addresses (non-ASCII) are refused; those visitors can
// write to the support address directly.
const EMAIL_RE = /^[A-Za-z0-9!#$%&'*+\/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+\/=?^_`{|}~-]+)*@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/;

/** True when `value` is exactly one plain email address, safe to use as a mail header. */
export function isContactEmail(value: string): boolean {
  return value.length <= CONTACT_LIMITS.emailMax && value.indexOf("@") <= 64 && EMAIL_RE.test(value);
}

// Anything that can end a line or hide text in a mail header: C0 and C1
// control characters (CR, LF, tab, NUL, DEL, NEL U+0085), the Unicode line and
// paragraph separators, and the bidirectional overrides used to disguise text.
const HEADER_UNSAFE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;

// Characters that take no space on screen. Not refused (some scripts need the
// zero-width joiners inside a name), just not counted towards a minimum.
const INVISIBLE = /[\u00ad\u200b-\u200f\u2060-\u2064\ufeff]/g;

function clean(value: unknown): string {
  return typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim() : "";
}

/** Message text: line breaks kept (every flavour becomes "\n"), other control characters dropped. */
function cleanMessage(value: unknown): string {
  return clean(value)
    .replace(/[\u0085\u2028\u2029]/g, "\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "")
    .trim();
}

/** A header-safe single line: a name or email with a line break in it is an injection attempt, not a typo. */
function singleLine(value: string): boolean {
  return !HEADER_UNSAFE.test(value);
}

function visibleLength(value: string): number {
  return value.replace(INVISIBLE, "").length;
}

export function topicLabel(id: ContactTopicId): string {
  return CONTACT_TOPICS.find((t) => t.id === id)?.label ?? "General question";
}

export function validateContact(raw: unknown): { ok: true; data: ContactInput } | { ok: false; errors: ContactErrors } {
  // Only these four keys are ever read, each must be a string, and nothing is
  // copied or merged from the input, so odd keys ("__proto__", "constructor")
  // and non-object JSON (null, arrays, numbers) have nothing to act on.
  const src = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const name = clean(src.name);
  const email = clean(src.email);
  const topic = clean(src.topic);
  const message = cleanMessage(src.message);
  const errors: ContactErrors = {};

  if (visibleLength(name) < CONTACT_LIMITS.nameMin) errors.name = "Enter your name.";
  else if (name.length > CONTACT_LIMITS.nameMax || !singleLine(name)) errors.name = `Keep your name under ${CONTACT_LIMITS.nameMax} characters, on one line.`;

  if (!email) errors.email = "Enter your email address so we can reply.";
  else if (!singleLine(email) || !isContactEmail(email)) errors.email = "That email address does not look right. Check it and try again.";

  if (!CONTACT_TOPICS.some((t) => t.id === topic)) errors.topic = "Choose what your message is about.";

  if (visibleLength(message) < CONTACT_LIMITS.messageMin) errors.message = `Tell us a little more (at least ${CONTACT_LIMITS.messageMin} characters).`;
  else if (message.length > CONTACT_LIMITS.messageMax) errors.message = `Keep your message under ${CONTACT_LIMITS.messageMax} characters.`;

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, data: { name, email, topic: topic as ContactTopicId, message } };
}
