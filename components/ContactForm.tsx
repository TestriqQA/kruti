"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, Check, ChevronDown, Loader2, Send } from "lucide-react";
import { COMPANY } from "@/lib/company";
import {
  CONTACT_LIMITS,
  CONTACT_TOPICS,
  validateContact,
  type ContactErrors,
  type ContactField,
  type ContactTopicId,
} from "@/lib/contact";

/**
 * The form on /contact. Posts JSON to /api/contact, which emails the support
 * mailbox; nothing is stored. Validation is lib/contact.ts, the same module the
 * route uses, so the browser and the server agree on what a valid message is
 * (the server's answer is the one that counts).
 *
 * "company" is a honeypot: real visitors never see or reach it, so it is
 * always sent empty. The route answers "sent" to anything that fills it.
 */

const FIELD_ORDER: readonly ContactField[] = ["name", "email", "topic", "message"];

const FALLBACK_ERROR = `We could not send your message. Check your connection and try again, or email us at ${COMPANY.supportEmail}.`;

// The gap to the control is on the label: a margin on the control would collapse out of the
// select's wrapper and push the chevron off centre. Text is 16px on phones because iOS Safari
// zooms the page when a focused control is smaller.
const LABEL = "mb-2 block text-sm font-semibold text-kx-head";
const CONTROL =
  "block w-full rounded-xl border bg-kx-surface px-4 py-3 text-base text-kx-ink outline-none transition-[border-color,box-shadow] placeholder:text-kx-muted focus:ring-4 sm:text-[15px]";
const CONTROL_OK = "border-kx-line focus:border-kx-cobalt focus:ring-kx-cobalt/15";
const CONTROL_BAD = "border-kx-red focus:border-kx-red focus:ring-kx-red/15";
const FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kx-cobalt";

interface Values {
  name: string;
  email: string;
  topic: ContactTopicId;
  message: string;
}

const EMPTY: Values = { name: "", email: "", topic: "general", message: "" };

function isTopic(value: string): value is ContactTopicId {
  return CONTACT_TOPICS.some((t) => t.id === value);
}

/** Reads the route's { error, fields } body without trusting its shape. */
function readFailure(body: unknown): { error: string | null; fields: ContactErrors } {
  const fields: ContactErrors = {};
  if (!body || typeof body !== "object") return { error: null, fields };
  const src = body as { error?: unknown; fields?: unknown };
  if (src.fields && typeof src.fields === "object") {
    const raw = src.fields as Record<string, unknown>;
    for (const key of FIELD_ORDER) {
      const msg = raw[key];
      if (typeof msg === "string" && msg) fields[key] = msg;
    }
  }
  return { error: typeof src.error === "string" && src.error ? src.error : null, fields };
}

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-2 flex items-start gap-1.5 text-sm text-kx-red">
      <AlertCircle className="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" />
      <span>{message}</span>
    </p>
  );
}

export default function ContactForm() {
  const [values, setValues] = useState<Values>(EMPTY);
  const [trap, setTrap] = useState("");
  const [errors, setErrors] = useState<ContactErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<{ firstName: string; email: string } | null>(null);
  // A ref as well as state: two clicks in the same tick both see sending === false.
  const inFlight = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const sentRef = useRef<HTMLHeadingElement>(null);
  const focusNameNext = useRef(false);

  // The submit button leaves the page with the form, and focus would fall back to
  // <body>. Move it to the confirmation, and back to the first field on "Send another".
  useEffect(() => {
    if (sent) {
      sentRef.current?.focus();
    } else if (focusNameNext.current) {
      focusNameNext.current = false;
      formRef.current?.querySelector<HTMLElement>("#contact-name")?.focus();
    }
  }, [sent]);

  function set<K extends ContactField>(field: K, value: Values[K]) {
    setValues((v) => ({ ...v, [field]: value }));
    if (errors[field]) {
      setErrors((e) => {
        const next = { ...e };
        delete next[field];
        return next;
      });
    }
  }

  function showFieldErrors(next: ContactErrors) {
    setErrors(next);
    const first = FIELD_ORDER.find((f) => next[f]);
    if (first) formRef.current?.querySelector<HTMLElement>(`#contact-${first}`)?.focus();
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (inFlight.current) return;
    setFormError(null);

    const check = validateContact(values);
    if (!check.ok) {
      showFieldErrors(check.errors);
      return;
    }

    inFlight.current = true;
    setSending(true);
    setErrors({});
    try {
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...check.data, company: trap }),
      });
      let body: unknown = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      // Only the route's own { ok: true } counts. A redirect to a sign-in page also ends in a 200, and that is not a sent message.
      if (res.ok && !res.redirected && (body as { ok?: unknown } | null)?.ok === true) {
        setSent({ firstName: check.data.name.split(/\s+/)[0] ?? check.data.name, email: check.data.email });
        return;
      }
      const failure = readFailure(body);
      if (res.status === 400 && Object.keys(failure.fields).length > 0) {
        showFieldErrors(failure.fields);
      } else {
        setFormError(failure.error ?? FALLBACK_ERROR);
      }
    } catch {
      setFormError(FALLBACK_ERROR);
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  function reset() {
    setValues(EMPTY);
    setTrap("");
    setErrors({});
    setFormError(null);
    focusNameNext.current = true;
    setSent(null);
  }

  if (sent) {
    return (
      <div role="status" className="rounded-2xl border border-kx-line bg-kx-wash p-6 text-center sm:p-10">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-kx-leaf-tint text-kx-leaf">
          <Check className="h-7 w-7" strokeWidth={2.75} aria-hidden="true" />
        </span>
        <h3 ref={sentRef} tabIndex={-1} className="mt-5 font-kxd text-2xl font-semibold tracking-tight text-kx-head outline-none">
          Message sent
        </h3>
        <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-kx-muted">
          Thanks, {sent.firstName}. We will reply to{" "}
          <span className="break-all font-semibold text-kx-ink">{sent.email}</span> within 24 hours on business days.
        </p>
        <button
          type="button"
          onClick={reset}
          className={`mt-7 inline-flex items-center justify-center rounded-full border border-kx-line bg-kx-surface px-6 py-3 text-[15px] font-semibold text-kx-head transition-colors hover:border-kx-cobalt hover:text-kx-cobalt ${FOCUS}`}
        >
          Send another message
        </button>
      </div>
    );
  }

  const count = values.message.length;
  const over = count > CONTACT_LIMITS.messageMax;
  const messageDescribedBy = ["contact-message-count", errors.message ? "contact-message-error" : ""].filter(Boolean).join(" ");

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="space-y-6">
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        <div className="min-w-0">
          <label htmlFor="contact-name" className={LABEL}>
            Name
          </label>
          <input
            id="contact-name"
            name="name"
            type="text"
            autoComplete="name"
            aria-required="true"
            placeholder="Your full name"
            maxLength={CONTACT_LIMITS.nameMax}
            value={values.name}
            onChange={(e) => set("name", e.target.value)}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? "contact-name-error" : undefined}
            className={`${CONTROL} ${errors.name ? CONTROL_BAD : CONTROL_OK}`}
          />
          <FieldError id="contact-name-error" message={errors.name} />
        </div>

        <div className="min-w-0">
          <label htmlFor="contact-email" className={LABEL}>
            Email
          </label>
          <input
            id="contact-email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            aria-required="true"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="you@example.com"
            maxLength={CONTACT_LIMITS.emailMax}
            value={values.email}
            onChange={(e) => set("email", e.target.value)}
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? "contact-email-error" : undefined}
            className={`${CONTROL} ${errors.email ? CONTROL_BAD : CONTROL_OK}`}
          />
          <FieldError id="contact-email-error" message={errors.email} />
        </div>
      </div>

      <div>
        <label htmlFor="contact-topic" className={LABEL}>
          What is this about?
        </label>
        <div className="relative">
          <select
            id="contact-topic"
            name="topic"
            value={values.topic}
            onChange={(e) => {
              if (isTopic(e.target.value)) set("topic", e.target.value);
            }}
            aria-invalid={errors.topic ? true : undefined}
            aria-describedby={errors.topic ? "contact-topic-error" : undefined}
            className={`${CONTROL} appearance-none pr-11 ${errors.topic ? CONTROL_BAD : CONTROL_OK}`}
          >
            {CONTACT_TOPICS.map((t) => (
              <option key={t.id} value={t.id} className="bg-kx-surface text-kx-ink">
                {t.label}
              </option>
            ))}
          </select>
          <ChevronDown
            className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-kx-muted"
            aria-hidden="true"
          />
        </div>
        <FieldError id="contact-topic-error" message={errors.topic} />
      </div>

      <div>
        <div className="mb-2 flex items-end justify-between gap-4">
          <label htmlFor="contact-message" className="block text-sm font-semibold text-kx-head">
            Message
          </label>
          <span
            id="contact-message-count"
            className={`text-xs tabular-nums ${over ? "font-semibold text-kx-red" : "text-kx-muted"}`}
          >
            {count} / {CONTACT_LIMITS.messageMax}
          </span>
        </div>
        <textarea
          id="contact-message"
          name="message"
          rows={6}
          aria-required="true"
          placeholder="Tell us what you need help with."
          value={values.message}
          onChange={(e) => set("message", e.target.value)}
          aria-invalid={errors.message || over ? true : undefined}
          aria-describedby={messageDescribedBy}
          className={`${CONTROL} min-h-[150px] resize-y leading-relaxed ${errors.message || over ? CONTROL_BAD : CONTROL_OK}`}
        />
        <FieldError id="contact-message-error" message={errors.message} />
      </div>

      {/* Honeypot. Off screen, out of the tab order and hidden from assistive tech: only a bot fills it.
          "invisible" as well, so browser autofill and password managers skip it: a real visitor whose
          browser filled in a company name would be told "sent" while the message was dropped. */}
      <div aria-hidden="true" className="pointer-events-none invisible absolute -left-[9999px] top-auto h-px w-px overflow-hidden opacity-0">
        <label htmlFor="contact-company">Company (leave this empty)</label>
        <input
          id="contact-company"
          name="company"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          data-1p-ignore="true"
          data-lpignore="true"
          data-form-type="other"
          value={trap}
          onChange={(e) => setTrap(e.target.value)}
        />
      </div>

      {formError && (
        <div role="alert" className="flex items-start gap-3 rounded-2xl border border-kx-red/25 bg-kx-red/[0.07] px-4 py-3.5 text-sm leading-relaxed text-kx-red">
          <AlertCircle className="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" />
          <span className="min-w-0 break-words">{formError}</span>
        </div>
      )}

      <div>
        <button
          type="submit"
          disabled={sending}
          className={`inline-flex w-full items-center justify-center gap-2.5 rounded-full bg-kx-btn px-8 py-3.5 text-[15px] font-semibold text-white shadow-[0_1px_0_0_rgb(255_255_255/0.25)_inset,0_12px_28px_-10px_rgb(37_99_235/0.65)] transition-all duration-200 hover:-translate-y-0.5 hover:bg-kx-btn-hover disabled:cursor-not-allowed disabled:opacity-70 disabled:hover:translate-y-0 motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:w-auto ${FOCUS}`}
        >
          {sending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
              Sending...
            </>
          ) : (
            <>
              <Send className="h-4 w-4" aria-hidden="true" />
              Send message
            </>
          )}
        </button>
        <p className="mt-4 text-sm leading-relaxed text-kx-muted">
          We use these details only to reply to you. See our{" "}
          <Link href="/privacy" className={`rounded font-semibold text-kx-cobalt underline-offset-4 hover:underline ${FOCUS}`}>
            Privacy Policy
          </Link>
          .
        </p>
      </div>
    </form>
  );
}
