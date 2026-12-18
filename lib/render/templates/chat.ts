import { html, raw } from "@/lib/render/html";
import { initialsOf, rgba } from "@/lib/render/document";
import type { BrowserTemplate } from "@/lib/render/templates/types";

/**
 * chat-mockup: a short exchange in a generic messaging window, under the
 * post's headline. The other side is a role ("Recruiter", "Client"), never a
 * real person's name, and there is no app's logo or chrome - plus a small
 * "Mockup" tag, so nobody reads it as a real screenshot.
 *
 * The thread clips at the window's bottom edge rather than shrinking type
 * forever: a message that does not fit is reported as clipped by the renderer,
 * and the pipeline's tightening drops it and draws again.
 */

const SEND =
  '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';

function headlineSize(text: string): number {
  if (text.length <= 22) return 66;
  if (text.length <= 36) return 58;
  return 50;
}

function messageSize(total: number): number {
  if (total <= 170) return 32;
  if (total <= 280) return 29;
  return 26;
}

export const chat: BrowserTemplate = ({ spec, theme: t }) => {
  const messages = (spec.messages ?? []).filter((m) => m.text.trim());
  const withWho = (spec.chatWith || "").trim() || "Chat";
  const total = messages.reduce((n, m) => n + m.text.length, 0);
  const dark = t.mode === "dark";

  const css = `
.page{position:absolute;inset:0;display:flex;flex-direction:column;gap:40px;padding:76px 76px 70px}
.glow{position:absolute;width:640px;height:640px;right:-220px;top:-240px;border-radius:50%;filter:blur(90px);background:${rgba(t.accent, dark ? 0.26 : 0.15)}}
.top{display:flex;flex-direction:column;gap:14px}
.headline{font-weight:800;font-size:${headlineSize(spec.headline)}px;line-height:1.06;letter-spacing:-.025em;color:${t.text}}
.subheadline{font-size:29px;line-height:1.3;color:${t.textMuted}}
.window{flex:1;min-height:0;display:flex;flex-direction:column;background:${t.surface};border:1.5px solid ${t.border};border-radius:40px;overflow:hidden;
  box-shadow:0 36px 80px ${rgba(dark ? "#000000" : t.text, dark ? 0.45 : 0.12)},0 6px 18px ${rgba(dark ? "#000000" : t.text, dark ? 0.3 : 0.06)}}
.bar{flex:none;display:flex;align-items:center;gap:20px;padding:24px 32px;border-bottom:1.5px solid ${t.border}}
.avatar{flex:none;width:64px;height:64px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${t.accent};color:${t.onAccent};font-weight:800;font-size:25px}
.who{display:flex;flex-direction:column;gap:2px;min-width:0}
.name{font-weight:600;font-size:30px;line-height:1.2;color:${t.text}}
.status{display:flex;align-items:center;gap:8px;font-size:21px;color:${t.textMuted}}
.live{width:11px;height:11px;border-radius:50%;background:${t.accent}}
.tag{margin-left:auto;font-size:17px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:${t.textMuted};opacity:.75}
.thread{flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column;gap:18px;padding:30px 32px;background:${t.bgAlt}}
.msg{max-width:80%;padding:20px 26px;border-radius:30px;font-weight:500;font-size:${messageSize(total)}px;line-height:1.32;overflow-wrap:break-word}
.them{align-self:flex-start;background:${t.surface};color:${t.text};border:1.5px solid ${t.border};border-bottom-left-radius:10px}
.me{align-self:flex-end;background:${t.accent};color:${t.onAccent};border-bottom-right-radius:10px}
.compose{flex:none;display:flex;align-items:center;gap:18px;padding:18px 24px 18px 32px;border-top:1.5px solid ${t.border}}
.field{flex:1;height:58px;border-radius:29px;background:${t.bgAlt};display:flex;align-items:center;padding:0 26px;font-size:22px;color:${t.textMuted}}
.send{flex:none;width:58px;height:58px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:${t.accent};color:${t.onAccent}}
`;

  const body = html`
<div class="glow"></div>
<div class="page">
  <div class="top">
    <div class="headline">${spec.headline}</div>
    ${spec.subheadline ? html`<div class="subheadline">${spec.subheadline}</div>` : ""}
  </div>
  <div class="window">
    <div class="bar">
      <div class="avatar">${initialsOf(withWho)}</div>
      <div class="who">
        <div class="name">${withWho}</div>
        <div class="status"><span class="live"></span><span>online</span></div>
      </div>
      <div class="tag">Mockup</div>
    </div>
    <div class="thread">
      ${messages.map((m) => html`<div class="msg ${m.from === "me" ? "me" : "them"}">${m.text}</div>`)}
    </div>
    <div class="compose">
      <div class="field">Write a message</div>
      <div class="send">${raw(SEND)}</div>
    </div>
  </div>
</div>`;

  return { css, body };
};
