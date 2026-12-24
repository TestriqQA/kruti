import { Resend } from "resend";
import { COMPANY } from "@/lib/company";
import { isContactEmail } from "@/lib/contact";

let _resend: Resend | null = null;
function getResend(): Resend {
  if (!_resend) {
    _resend = new Resend(process.env.RESEND_API_KEY);
  }
  return _resend;
}

/** Escape HTML special characters to prevent injection in email templates */
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface NewsletterContent {
  title: string;
  subject: string;
  intro: { hook: string; preview: string };
  sections: Array<{ heading: string; content: string; keyTakeaway: string }>;
  featuredInsight: { quote: string; context: string };
  cta: { heading: string; text: string; action: string };
  signoff: string;
}

/**
 * Newsletter text as one subject line. The body is AI-written and then freely
 * edited by the user (PATCH stores any JSON), so a CR/LF here would reach the
 * mail headers as-is; collapse every control character to a space. An empty
 * subject falls back to the title so the email never goes out blank.
 */
function newsletterSubject(content: NewsletterContent): string {
  const clean = (v: unknown) =>
    typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim() : "";
  return clean(content.subject) || clean(content.title) || "Newsletter";
}

function buildHtml(content: NewsletterContent, authorName: string): string {
  // Every newsletter field is AI-written and user-editable text, not markup
  // (the prompt asks for "No markdown"), so all of it is escaped here: a stray
  // "<" or "&" no longer breaks the layout, and pasted tags or links render as
  // literal text instead of live HTML. Line breaks survive via pre-wrap.
  // Non-strings (a hand-edited body can hold anything) render as empty.
  const t = (v: unknown) => (typeof v === "string" ? escapeHtml(v) : "");
  const sections = Array.isArray(content.sections) ? content.sections : [];
  const intro = content.intro ?? ({} as NewsletterContent["intro"]);
  const insight = content.featuredInsight ?? ({} as NewsletterContent["featuredInsight"]);
  const cta = content.cta ?? ({} as NewsletterContent["cta"]);

  const sectionHtml = sections
    .map(
      (s) => `
      <div style="margin-bottom:28px;padding-left:16px;border-left:4px solid #0A66C2;">
        <h2 style="font-size:18px;font-weight:700;color:#111827;margin:0 0 10px 0;">${t(s?.heading)}</h2>
        <p style="font-size:15px;color:#374151;line-height:1.7;margin:0 0 10px 0;white-space:pre-wrap;">${t(s?.content)}</p>
        <div style="background:#EFF6FF;border-radius:8px;padding:10px 14px;">
          <p style="font-size:13px;color:#0A66C2;font-weight:600;margin:0;">💡 Key Takeaway: ${t(s?.keyTakeaway)}</p>
        </div>
      </div>`
    )
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>${escapeHtml(newsletterSubject(content))}</title></head>
<body style="margin:0;padding:0;background:#F3F4F6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <div style="max-width:600px;margin:32px auto;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);">

    <!-- Header -->
    <div style="background:#0A66C2;padding:32px 36px;text-align:center;">
      <p style="font-size:12px;color:rgba(255,255,255,0.7);text-transform:uppercase;letter-spacing:2px;margin:0 0 8px 0;">Newsletter</p>
      <h1 style="font-size:24px;font-weight:800;color:#fff;margin:0;line-height:1.3;">${t(content.title)}</h1>
    </div>

    <!-- Body -->
    <div style="padding:36px;">

      <!-- Intro -->
      <p style="font-size:16px;font-weight:700;color:#111827;line-height:1.6;margin:0 0 10px 0;">${t(intro.hook)}</p>
      <p style="font-size:15px;color:#6B7280;line-height:1.7;margin:0 0 32px 0;">${t(intro.preview)}</p>

      <!-- Sections -->
      ${sectionHtml}

      <!-- Featured Insight -->
      <div style="background:linear-gradient(135deg,#EFF6FF,#EEF2FF);border-radius:12px;padding:24px;margin:28px 0;">
        <p style="font-size:17px;font-weight:600;color:#1E293B;font-style:italic;margin:0 0 10px 0;">"${t(insight.quote)}"</p>
        <p style="font-size:14px;color:#64748B;margin:0;">${t(insight.context)}</p>
      </div>

      <!-- CTA -->
      <div style="background:#EFF6FF;border-radius:12px;padding:24px;margin:28px 0;">
        <h3 style="font-size:17px;font-weight:700;color:#0A66C2;margin:0 0 10px 0;">${t(cta.heading)}</h3>
        <p style="font-size:15px;color:#374151;margin:0 0 10px 0;">${t(cta.text)}</p>
        <p style="font-size:15px;font-weight:600;color:#0A66C2;margin:0;">${t(cta.action)}</p>
      </div>

      <!-- Sign-off -->
      <p style="font-size:15px;color:#6B7280;font-style:italic;margin:24px 0 0 0;">${t(content.signoff)}</p>
      <p style="font-size:15px;font-weight:600;color:#111827;margin:8px 0 0 0;">${escapeHtml(authorName)}</p>
    </div>

    <!-- Footer -->
    <div style="background:#F9FAFB;padding:20px 36px;text-align:center;border-top:1px solid #E5E7EB;">
      <p style="font-size:12px;color:#9CA3AF;margin:0;">Sent via Kruti.io · You're receiving this because you subscribed.</p>
    </div>
  </div>
</body>
</html>`;
}

// ── Trial Reminder Emails ──

function buildTrialReminderHtml({
  userName,
  daysRemaining,
  subscribeUrl,
}: {
  userName: string;
  daysRemaining: number;
  subscribeUrl: string;
}): string {
  const heading =
    daysRemaining === 0
      ? "Your free trial has ended"
      : daysRemaining === 1
        ? "Your trial ends tomorrow"
        : `Your trial ends in ${daysRemaining} days`;

  const message =
    daysRemaining === 0
      ? "Your 7-day free trial has ended. You can still view your existing posts and content, but you won't be able to generate new posts or schedule them until you subscribe."
      : daysRemaining === 1
        ? "This is your last full day on the free trial. After tomorrow, you won't be able to generate new AI posts or schedule them to LinkedIn. Subscribe now to keep your content flowing."
        : `You have ${daysRemaining} days left on your free trial. Don't lose access to AI-powered post generation, auto-scheduling, and LinkedIn publishing.`;

  const ctaText = daysRemaining === 0 ? "Subscribe to Continue" : "Subscribe Now";

  // Validate subscribeUrl is from our domain (prevent open redirect)
  const safeUrl = escapeHtml(subscribeUrl.replace(/[<>"']/g, ""));

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>${heading}</title></head>
<body style="margin:0;padding:0;background:#F3F4F6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <div style="max-width:600px;margin:32px auto;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);">

    <!-- Header -->
    <div style="background:#0A66C2;padding:32px 36px;text-align:center;">
      <p style="font-size:12px;color:rgba(255,255,255,0.7);text-transform:uppercase;letter-spacing:2px;margin:0 0 8px 0;">Kruti.io</p>
      <h1 style="font-size:24px;font-weight:800;color:#fff;margin:0;line-height:1.3;">${heading}</h1>
    </div>

    <!-- Body -->
    <div style="padding:36px;">
      <p style="font-size:16px;color:#111827;line-height:1.6;margin:0 0 20px 0;">Hi ${escapeHtml(userName)},</p>
      <p style="font-size:15px;color:#374151;line-height:1.7;margin:0 0 24px 0;">${message}</p>

      <!-- What you get -->
      <div style="background:#EFF6FF;border-radius:12px;padding:20px;margin:0 0 24px 0;">
        <p style="font-size:14px;font-weight:700;color:#0A66C2;margin:0 0 12px 0;">With a subscription, you get:</p>
        <ul style="font-size:14px;color:#374151;line-height:1.8;margin:0;padding-left:20px;">
          <li>30 AI-generated LinkedIn posts per month</li>
          <li>Auto-scheduling &amp; LinkedIn auto-posting</li>
          <li>AI image generation for every post</li>
          <li>Personalized content strategy</li>
        </ul>
      </div>

      <!-- CTA -->
      <div style="text-align:center;margin:28px 0;">
        <a href="${safeUrl}" style="display:inline-block;background:#0A66C2;color:#fff;font-size:16px;font-weight:700;padding:14px 36px;border-radius:10px;text-decoration:none;">${ctaText}</a>
      </div>

      <p style="font-size:13px;color:#9CA3AF;text-align:center;margin:0;">Starting at just ₹999/month</p>
    </div>

    <!-- Footer -->
    <div style="background:#F9FAFB;padding:20px 36px;text-align:center;border-top:1px solid #E5E7EB;">
      <p style="font-size:12px;color:#9CA3AF;margin:0;">Sent by Kruti.io · Your AI LinkedIn content assistant</p>
    </div>
  </div>
</body>
</html>`;
}

export async function sendTrialReminderEmail({
  to,
  userName,
  daysRemaining,
  subscribeUrl,
}: {
  to: string;
  userName: string;
  daysRemaining: number;
  subscribeUrl: string;
}): Promise<{ success: boolean; error?: string }> {
  if (!process.env.RESEND_API_KEY || process.env.RESEND_API_KEY === "re_REPLACE_ME") {
    console.log(`[Email] Trial reminder (${daysRemaining}d) skipped - RESEND_API_KEY not configured`);
    return { success: true };
  }

  const from = process.env.FROM_EMAIL || "onboarding@resend.dev";
  const subject =
    daysRemaining === 0
      ? "Your Kruti.io trial has ended"
      : daysRemaining === 1
        ? "Last full day of your Kruti.io trial"
        : `Your Kruti.io trial ends in ${daysRemaining} days`;

  try {
    const { error } = await getResend().emails.send({
      from,
      to,
      subject,
      html: buildTrialReminderHtml({ userName, daysRemaining, subscribeUrl }),
    });

    if (error) {
      return { success: false, error: error.message };
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message ?? "Email send failed" };
  }
}

// ── Profile Completeness Emails ──

function buildProfileUpdateHtml({
  userName,
  gaps,
  setupUrl,
}: {
  userName: string;
  gaps: Array<{ label: string; hint: string }>;
  setupUrl: string;
}): string {
  // Same treatment as the trial reminder: strip anything that could break out
  // of the href, then escape what is left.
  const safeUrl = escapeHtml(setupUrl.replace(/[<>"']/g, ""));
  const items = gaps
    .map(
      (g) => `
          <li style="margin-bottom:12px;">
            <span style="font-size:15px;font-weight:600;color:#111827;">${escapeHtml(g.label)}</span><br/>
            <span style="font-size:14px;color:#6B7280;line-height:1.6;">${escapeHtml(g.hint)}</span>
          </li>`
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>Finish your Kruti.io profile</title></head>
<body style="margin:0;padding:0;background:#F3F4F6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <div style="max-width:600px;margin:32px auto;background:#FFFFFF;border-radius:12px;overflow:hidden;">
    <div style="background:#0A66C2;padding:26px 36px;">
      <p style="margin:0;font-size:20px;font-weight:700;color:#FFFFFF;">Kruti.io</p>
    </div>
    <div style="padding:32px 36px;">
      <h1 style="margin:0 0 16px 0;font-size:22px;font-weight:700;color:#111827;">We need one more thing from your profile</h1>
      <p style="margin:0 0 16px 0;font-size:15px;color:#374151;line-height:1.7;">Hi ${escapeHtml(userName)},</p>
      <p style="margin:0 0 16px 0;font-size:15px;color:#374151;line-height:1.7;">
        Your posts are written from your profile, so we have added a few questions to your setup to keep them sounding like you rather than like anybody in your industry.
      </p>
      <p style="margin:0 0 20px 0;font-size:15px;color:#374151;line-height:1.7;">
        Your account is missing the answers below, so <strong style="color:#111827;">post writing, image generation and scheduling are paused</strong> until they are filled in.
      </p>
      <ul style="margin:0 0 26px 0;padding-left:20px;">${items}
      </ul>
      <a href="${safeUrl}" style="display:inline-block;background:#0A66C2;color:#FFFFFF;font-size:15px;font-weight:600;text-decoration:none;padding:13px 28px;border-radius:8px;">Finish my profile</a>
      <p style="margin:22px 0 0 0;font-size:14px;color:#6B7280;line-height:1.7;">
        It takes about two minutes, and everything switches back on the moment you save &mdash; whether you are on the free trial or a paid plan.
      </p>
    </div>
    <div style="background:#F9FAFB;padding:20px 36px;text-align:center;border-top:1px solid #E5E7EB;">
      <p style="font-size:12px;color:#9CA3AF;margin:0;">Sent by Kruti.io &middot; Your AI LinkedIn content assistant</p>
    </div>
  </div>
</body>
</html>`;
}

export async function sendProfileUpdateEmail({
  to,
  userName,
  gaps,
  setupUrl,
}: {
  to: string;
  userName: string;
  gaps: Array<{ label: string; hint: string }>;
  setupUrl: string;
}): Promise<{ success: boolean; error?: string }> {
  if (!process.env.RESEND_API_KEY || process.env.RESEND_API_KEY === "re_REPLACE_ME") {
    console.log("[Email] Profile update request skipped - RESEND_API_KEY not configured");
    return { success: true };
  }

  const from = process.env.FROM_EMAIL || "onboarding@resend.dev";

  try {
    const { error } = await getResend().emails.send({
      from,
      to,
      subject: "Action needed: finish your Kruti.io profile",
      html: buildProfileUpdateHtml({ userName, gaps, setupUrl }),
    });

    if (error) {
      return { success: false, error: error.message };
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message ?? "Email send failed" };
  }
}

// ── Newsletter Emails ──

/**
 * Whether a parsed newsletter body is something sendNewsletterEmail can send.
 * Exported so the send cron can tell a body that will never send (no retry
 * can fix it) from a delivery failure worth retrying, before it claims the row.
 */
export function isSendableNewsletterContent(content: unknown): content is NewsletterContent {
  return !!content && typeof content === "object" && !Array.isArray(content);
}

export async function sendNewsletterEmail({
  to,
  authorName,
  content,
}: {
  to: string;
  authorName: string;
  content: NewsletterContent;
}): Promise<{ success: boolean; error?: string }> {
  // PATCH only checks the body is valid JSON, so "null", a string or an array
  // parse fine and reach here. buildHtml tolerates missing fields, but with no
  // object at all there is nothing to send: fail with a readable reason (the
  // callers restore the row) instead of a TypeError, and before the dev-mode
  // "no key" success below so a broken body is not marked sent.
  if (!isSendableNewsletterContent(content)) {
    return { success: false, error: "Invalid newsletter content" };
  }

  if (!process.env.RESEND_API_KEY || process.env.RESEND_API_KEY === "re_REPLACE_ME") {
    // Not a success: the callers mark the newsletter "sent" on one.
    console.error("[Email] RESEND_API_KEY not configured - newsletter not sent");
    return { success: false, error: "Email is not set up on this server, so the newsletter was not sent." };
  }

  const from = process.env.FROM_EMAIL || "onboarding@resend.dev";

  try {
    const { error } = await getResend().emails.send({
      from,
      to,
      subject: newsletterSubject(content),
      html: buildHtml(content, authorName),
    });

    if (error) {
      return { success: false, error: error.message };
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message ?? "Email send failed" };
  }
}

// ── Contact form ──

/**
 * Forwards a message from the public contact form to the support mailbox.
 *
 * Reply-To is the visitor's address, so support answers from their own mail
 * client and the reply goes straight to the person who wrote. Every value is
 * escaped: the form is public, so its contents are untrusted.
 *
 * Unlike the reminder emails, a missing mail key is reported as a failure
 * (`not_configured`) rather than a silent success: telling a visitor "sent"
 * when nothing was sent would lose their message.
 */
/** One header-safe line: control characters, line separators and bidi overrides become a space. */
function headerLine(value: string, max: number): string {
  const line = value
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Cut by code point, so the limit never leaves half an emoji behind.
  return Array.from(line).slice(0, max).join("");
}

/** A failure reason that is safe to log: no addresses, one short line. */
function safeReason(value: unknown): string {
  const text = typeof value === "string" && value ? value : "Email send failed";
  return headerLine(text.replace(/[^\s<>"']+@[^\s<>"']+/g, "[address]"), 200);
}

export async function sendContactEmail({
  name,
  email,
  topic,
  message,
}: {
  name: string;
  email: string;
  topic: string;
  message: string;
}): Promise<{ success: boolean; error?: string }> {
  if (!process.env.RESEND_API_KEY || process.env.RESEND_API_KEY === "re_REPLACE_ME") {
    console.log("[Email] Contact form message not sent - RESEND_API_KEY not configured");
    return { success: false, error: "not_configured" };
  }

  // The route validates with lib/contact.ts; this is the same check again at
  // the point where the values become mail headers, so no other caller can
  // skip it. The Reply-To is the visitor's address by design, and must be
  // exactly one plain address.
  if (!isContactEmail(email)) return { success: false, error: "invalid_reply_to" };
  const subjectName = headerLine(name, 80);
  const subjectTopic = headerLine(topic, 60);

  const from = process.env.FROM_EMAIL || "onboarding@resend.dev";
  const to = process.env.CONTACT_TO_EMAIL || COMPANY.supportEmail;
  const body = escapeHtml(message).replace(/\n/g, "<br/>");

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>Contact form message</title></head>
<body style="margin:0;padding:0;background:#F3F4F6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <div style="max-width:600px;margin:32px auto;background:#FFFFFF;border-radius:12px;overflow:hidden;">
    <div style="background:#2563EB;padding:22px 32px;">
      <p style="margin:0;font-size:18px;font-weight:700;color:#FFFFFF;">Kruti.io contact form</p>
    </div>
    <div style="padding:28px 32px;">
      <table style="width:100%;border-collapse:collapse;font-size:14px;color:#374151;">
        <tr><td style="padding:6px 0;width:90px;color:#6B7280;">From</td><td style="padding:6px 0;font-weight:600;color:#111827;">${escapeHtml(name)}</td></tr>
        <tr><td style="padding:6px 0;color:#6B7280;">Email</td><td style="padding:6px 0;">${escapeHtml(email)}</td></tr>
        <tr><td style="padding:6px 0;color:#6B7280;">About</td><td style="padding:6px 0;">${escapeHtml(topic)}</td></tr>
      </table>
      <div style="margin-top:18px;padding:18px 20px;background:#F9FAFB;border:1px solid #E5E7EB;border-radius:10px;font-size:15px;color:#111827;line-height:1.7;">${body}</div>
      <p style="margin:18px 0 0 0;font-size:13px;color:#6B7280;line-height:1.6;">Reply to this email to answer ${escapeHtml(name)} directly.</p>
    </div>
  </div>
</body>
</html>`;

  try {
    const { error } = await getResend().emails.send({
      from,
      to,
      replyTo: [email],
      subject: `Contact form: ${subjectTopic} - ${subjectName}`,
      html,
      text: `From: ${name}\nEmail: ${email}\nAbout: ${topic}\n\n${message}`,
    });
    if (error) return { success: false, error: safeReason(error.message) };
    return { success: true };
  } catch (err: unknown) {
    return { success: false, error: safeReason(err instanceof Error ? err.message : undefined) };
  }
}
