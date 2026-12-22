import { IMAGE_CATEGORIES, type ImageCategory } from "@/lib/image-categories";
import { renderDocument } from "@/lib/render/document";
import { socialPost } from "@/lib/render/templates/social-post";
import { chat } from "@/lib/render/templates/chat";
import { codeSnippet } from "@/lib/render/templates/code";
import { iceberg } from "@/lib/render/templates/iceberg";
import { stickyNotes } from "@/lib/render/templates/sticky-notes";
import { timeline } from "@/lib/render/templates/timeline";
import { typographyPoster } from "@/lib/render/templates/typography";
import { vennMatrix } from "@/lib/render/templates/venn";
import { redFlags } from "@/lib/render/templates/red-flags";
import { starterPack } from "@/lib/render/templates/starter-pack";
import { notesPage } from "@/lib/render/templates/notes-page";
import { notificationMockup } from "@/lib/render/templates/notifications";
import { audiogram } from "@/lib/render/templates/audiogram";
import { receipt } from "@/lib/render/templates/receipt";
import { editorialCover } from "@/lib/render/templates/editorial";
import { annotatedPage } from "@/lib/render/templates/annotated";
import { infographic } from "@/lib/render/templates/infographic";
import { dataChart } from "@/lib/render/templates/data-chart";
import { flowchart } from "@/lib/render/templates/flowchart";
import { mindMap } from "@/lib/render/templates/mind-map";
import { comparison } from "@/lib/render/templates/comparison";
import { quoteCard } from "@/lib/render/templates/quote";
import { playbook } from "@/lib/render/templates/playbook";
import { eventBanner } from "@/lib/render/templates/event";
import { photoFrame } from "@/lib/render/templates/photo-frame";
import { deckSlide, type DeckSlide } from "@/lib/render/templates/deck";
import type { ImageTheme } from "@/lib/image-themes";
import type { ImageSpec } from "@/lib/image-spec";
import type { BrowserTemplate, BrowserTemplateInput } from "@/lib/render/templates/types";

/**
 * The browser renderer's templates, one per "browser" strategy style.
 *
 * Server-only in practice (the pipeline and /render-preview import it), but
 * free of server imports, like the registry it reads.
 */
const TEMPLATES: Record<string, BrowserTemplate> = {
  "social-screenshot": socialPost,
  "chat-mockup": chat,
  "timeline-road": timeline,
  iceberg,
  "sticky-notes": stickyNotes,
  "code-snippet": codeSnippet,
  "typography-poster": typographyPoster,
  "venn-matrix": vennMatrix,
  "red-flags": redFlags,
  "starter-pack": starterPack,
  "notes-page": notesPage,
  "notification-mockup": notificationMockup,
  audiogram,
  "receipt-mockup": receipt,
  "editorial-cover": editorialCover,
  "annotated-page": annotatedPage,
  infographic,
  "data-chart": dataChart,
  "flowchart-framework": flowchart,
  "mind-map": mindMap,
  "before-after": comparison,
  "quote-card": quoteCard,
  "playbook-cover": playbook,
  "event-banner": eventBanner,
  "photo-frame": photoFrame,
};

// Checked once at load, like the registry's own rules: a browser style with no
// template would always fall back to satori, which looks like a working style
// that silently never uses its design.
{
  const missing = IMAGE_CATEGORIES.filter((c) => c.strategy === "browser" && !TEMPLATES[c.id]).map((c) => c.id);
  const stray = Object.keys(TEMPLATES).filter((id) => IMAGE_CATEGORIES.find((c) => c.id === id)?.strategy !== "browser");
  if (missing.length > 0 || stray.length > 0) {
    throw new Error(
      `Browser templates out of step with the registry: missing ${missing.join(", ") || "none"}; not browser styles ${stray.join(", ") || "none"}`
    );
  }
}

export function hasBrowserTemplate(category: ImageCategory): boolean {
  return category.strategy === "browser" && !!TEMPLATES[category.id];
}

/** The complete HTML page for one image, every spec string escaped. */
export function buildBrowserHtml(category: ImageCategory, input: Omit<BrowserTemplateInput, "canvas">): string {
  const template = TEMPLATES[category.id];
  if (!template) throw new Error(`no browser template for "${category.id}"`);
  const { css, body } = template({ ...input, canvas: category.canvas });
  return renderDocument({ width: category.canvas.width, height: category.canvas.height, theme: input.theme, css, body });
}

/** The complete HTML page for one carousel slide. Its design comes from the deck, not from a style. */
export function buildSlideHtml(category: ImageCategory, spec: ImageSpec, theme: ImageTheme, slide: DeckSlide): string {
  const { css, body } = deckSlide(spec, theme, slide);
  return renderDocument({ width: category.canvas.width, height: category.canvas.height, theme, css, body });
}
