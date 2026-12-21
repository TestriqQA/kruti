import { html, raw } from "@/lib/render/html";
import { initialsOf, rgba } from "@/lib/render/document";
import type { BrowserTemplate } from "@/lib/render/templates/types";

/**
 * social-screenshot: one post card, drawn as a generic social feed card - no
 * platform's logo, colours or exact chrome. The author is the user themself
 * (their own name and headline), and the body is the post's key line.
 *
 * Draws the same words as the satori SocialCard, so either renderer satisfies
 * the same requiredText: bodyText when there is one, else the headline, plus
 * the subheadline as a muted line under it.
 */

const ICONS = {
  globe:
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/></svg>',
  dots: '<svg viewBox="0 0 24 24" width="34" height="34" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
  like: '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M7 10v11H4V10h3zm0 0 4-7c1.7 0 2.6 1.2 2.2 2.9L12.6 9H19a2 2 0 0 1 2 2.3l-1.2 7.2A3 3 0 0 1 16.8 21H7"/></svg>',
  comment:
    '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4V5z"/></svg>',
  repost:
    '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3l3 3-3 3M20 6H8a4 4 0 0 0-4 4v1M7 21l-3-3 3-3M4 18h12a4 4 0 0 0 4-4v-1"/></svg>',
  send: '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M21 3 10 14M21 3l-7 18-4-7-7-4 18-7z"/></svg>',
  thumb:
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M7 10v11H3V10h4zm2 11V10l4-7c1.9 0 2.9 1.3 2.4 3.2L14.8 9H20a2 2 0 0 1 2 2.3l-1.2 7.2A3 3 0 0 1 17.8 21H9z"/></svg>',
  heart:
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M12 21s-7.5-4.6-9.5-9.3C1.1 8.3 3.2 4.5 7 4.5c2 0 3.6 1.1 5 3 1.4-1.9 3-3 5-3 3.8 0 5.9 3.8 4.5 7.2C19.5 16.4 12 21 12 21z"/></svg>',
  bulb: '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2zM9 19h6v1.5a1.5 1.5 0 0 1-1.5 1.5h-3A1.5 1.5 0 0 1 9 20.5V19z"/></svg>',
};

function bodySize(text: string): number {
  if (text.length <= 80) return 54;
  if (text.length <= 130) return 46;
  return 40;
}

export const socialPost: BrowserTemplate = ({ spec, theme: t, author }) => {
  const name = (author?.name || "").trim() || "Your Name";
  const sub = (author?.headline || "").replace(/\s+/g, " ").trim();
  const body = (spec.bodyText || spec.headline).trim();
  const dark = t.mode === "dark";

  const css = `
.glow{position:absolute;border-radius:50%;filter:blur(90px)}
.g1{width:620px;height:620px;left:-180px;top:-200px;background:${rgba(t.accent, dark ? 0.28 : 0.16)}}
.g2{width:560px;height:560px;right:-160px;bottom:-180px;background:${rgba(t.accent, dark ? 0.18 : 0.1)}}
.stage{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:84px}
.card{width:880px;display:flex;flex-direction:column;gap:34px;padding:54px 58px 30px;background:${t.surface};border:1.5px solid ${t.border};border-radius:38px;
  box-shadow:0 40px 90px ${rgba(dark ? "#000000" : t.text, dark ? 0.45 : 0.13)},0 8px 22px ${rgba(dark ? "#000000" : t.text, dark ? 0.3 : 0.07)}}
.head{display:flex;align-items:center;gap:26px}
.avatar{flex:none;width:100px;height:100px;border-radius:50%;display:flex;align-items:center;justify-content:center;
  background:${t.accent};color:${t.onAccent};font-weight:800;font-size:38px;letter-spacing:.02em;
  box-shadow:0 0 0 6px ${t.surface},0 0 0 10px ${rgba(t.accent, 0.35)}}
.who{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px}
.name{font-weight:800;font-size:36px;line-height:1.15;color:${t.text};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sub{font-size:24px;line-height:1.3;color:${t.textMuted};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.meta{display:flex;align-items:center;gap:8px;font-size:21px;color:${t.textMuted}}
.more{flex:none;color:${t.textMuted};align-self:flex-start}
.body{font-weight:600;font-size:${bodySize(body)}px;line-height:1.26;letter-spacing:-.012em;color:${t.text};overflow-wrap:break-word}
.note{margin-top:-14px;font-size:26px;line-height:1.35;color:${t.textMuted}}
.react{display:flex;align-items:center}
.dot{width:44px;height:44px;border-radius:50%;display:flex;align-items:center;justify-content:center;border:3px solid ${t.surface};margin-right:-10px}
.d1{background:${t.accent};color:${t.onAccent}}
.d2{background:${t.text};color:${t.surface}}
.d3{background:${t.textMuted};color:${t.surface}}
.rule{height:1.5px;background:${t.border}}
.actions{display:flex;justify-content:space-between;padding:0 6px}
.act{display:flex;align-items:center;gap:12px;font-size:24px;font-weight:600;color:${t.textMuted}}
.tag{position:absolute;right:34px;bottom:26px;font-size:17px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:${t.textMuted};opacity:.75}
`;

  const body_ = html`
<div class="glow g1"></div><div class="glow g2"></div>
<div class="stage">
  <div class="card">
    <div class="head">
      <div class="avatar">${initialsOf(name)}</div>
      <div class="who">
        <div class="name">${name}</div>
        ${sub ? html`<div class="sub">${sub}</div>` : ""}
        <div class="meta"><span>Just now</span><span>·</span>${raw(ICONS.globe)}</div>
      </div>
      <div class="more">${raw(ICONS.dots)}</div>
    </div>
    <div class="body">${body}</div>
    ${spec.subheadline ? html`<div class="note">${spec.subheadline}</div>` : ""}
    <div class="react">
      <div class="dot d1">${raw(ICONS.thumb)}</div><div class="dot d2">${raw(ICONS.heart)}</div><div class="dot d3">${raw(ICONS.bulb)}</div>
    </div>
    <div class="rule"></div>
    <div class="actions">
      <div class="act">${raw(ICONS.like)}<span>Like</span></div>
      <div class="act">${raw(ICONS.comment)}<span>Comment</span></div>
      <div class="act">${raw(ICONS.repost)}<span>Repost</span></div>
      <div class="act">${raw(ICONS.send)}<span>Send</span></div>
    </div>
  </div>
</div>
<div class="tag">Mockup</div>`;

  return { css, body: body_ };
};
