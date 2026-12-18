import type { SafeHtml } from "@/lib/render/html";
import type { ImageTheme } from "@/lib/image-themes";
import type { ImageCanvas } from "@/lib/image-categories";
import type { ImageSpec } from "@/lib/image-spec";

export interface BrowserTemplateInput {
  spec: ImageSpec;
  theme: ImageTheme;
  canvas: ImageCanvas;
  author?: { name?: string | null; headline?: string | null };
}

/**
 * One browser-drawn style: trusted CSS plus a body built with `html`, so every
 * spec string is escaped. Must put each required string ALONE in its own
 * element (like satori's rule): the verifier reads text per element.
 */
export type BrowserTemplate = (input: BrowserTemplateInput) => { css: string; body: SafeHtml };
