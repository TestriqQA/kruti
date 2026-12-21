/**
 * A tiny HTML builder for the browser renderer's templates.
 *
 * Every interpolated value is escaped unless it is a `SafeHtml` made by this
 * module (`html` or `raw`), so a post's words or the model's spec strings can
 * never become markup. React's renderToStaticMarkup would do the same, but
 * react-dom/server is refused in the App Router's server layer, which is where
 * the image pipeline runs.
 *
 * Pure and dependency-free.
 */

export class SafeHtml {
  constructor(readonly value: string) {}
  toString(): string {
    return this.value;
  }
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

type Part = SafeHtml | string | number | false | null | undefined | Part[];

function render(part: Part): string {
  if (part === false || part === null || part === undefined) return "";
  if (Array.isArray(part)) return part.map(render).join("");
  if (part instanceof SafeHtml) return part.value;
  return escapeHtml(part);
}

/** Tagged template: the literal parts are trusted, every `${value}` is escaped. */
export function html(strings: TemplateStringsArray, ...values: Part[]): SafeHtml {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += render(values[i]) + strings[i + 1];
  return new SafeHtml(out);
}

/** Trusted markup written in this codebase (an SVG icon, a CSS block). Never user or model text. */
export function raw(trusted: string): SafeHtml {
  return new SafeHtml(trusted);
}
