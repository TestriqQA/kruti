import type { SafeHtml } from "@/lib/render/html";
import type { ImageTheme } from "@/lib/image-themes";
import type { ImageCanvas } from "@/lib/image-categories";
import type { ImageSpec } from "@/lib/image-spec";

export interface BrowserTemplateInput {
  spec: ImageSpec;
  theme: ImageTheme;
  canvas: ImageCanvas;
  author?: { name?: string | null; headline?: string | null };
  /**
   * photo-frame only: the user's photo as a data: URI, already cropped to the
   * layout's box (lib/render/photo.ts). The renderer blocks every request, so
   * the picture travels inside the page.
   */
  photo?: string;
}

/**
 * One browser-drawn style: trusted CSS plus a body built with `html`, so every
 * spec string is escaped. Must put each required string ALONE in its own
 * element (like satori's rule): the verifier reads text per element.
 */
export type BrowserTemplate = (input: BrowserTemplateInput) => { css: string; body: SafeHtml };
