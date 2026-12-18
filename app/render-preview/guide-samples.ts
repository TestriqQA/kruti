/**
 * The five reference outputs from the image-engine guide (docs/plans/image-engine-plan.md,
 * Phase A), as fixed specs. /render-preview draws the code ones through the real
 * renderer AND verifier, and shows the exact prompt the model ones would send,
 * so the guide's acceptance set can be looked at without generating a post or
 * spending a token.
 *
 * Mock content only: no real person, brand or platform logo.
 */
import type { ImageSpec } from "@/lib/image-spec";

export interface GuideSample {
  /** What the guide calls this sample. */
  title: string;
  categoryId: string;
  themeId: string;
  /** Set when the style's renderer is not built yet: the gallery shows a note instead. */
  pending?: string;
  fields: Partial<ImageSpec>;
}

export const GUIDE_SAMPLES: GuideSample[] = [
  {
    title: "A. Professional social post mockup",
    categoryId: "social-screenshot",
    themeId: "arctic",
    fields: {
      headline: "Software that lasts",
      subheadline: "2h",
      bodyText:
        "Good software is not just code that works. It stays understandable, observable and maintainable as the product grows.",
    },
  },
  {
    title: "B. Educational infographic",
    categoryId: "infographic",
    themeId: "paper",
    fields: {
      headline: "How Releases Stay Calm",
      subheadline: "Four habits of teams that ship every week",
      nodes: ["Small Batches", "Automated Checks", "Feature Flags", "Fast Rollback"],
      icons: ["process", "search", "branch", "time"],
      notes: [
        "Merge little and often so each change is easy to review",
        "Tests run on every push before anyone has to look",
        "Ship code dark and switch it on when it is ready",
        "One command takes the last release back",
      ],
      heroIcon: "roadmap",
      cards: ["Less Firefighting"],
    },
  },
  {
    title: "C. Chat screenshot",
    categoryId: "chat-mockup",
    themeId: "arctic",
    fields: {
      headline: "The Question That Changed My Reviews",
      chatWith: "New Teammate",
      messages: [
        { from: "them", text: "Why do you ask why on every pull request?" },
        { from: "me", text: "Because the code shows what changed, not why it had to." },
        { from: "them", text: "So the description matters more than the diff?" },
        { from: "me", text: "For the next person reading it, yes. Every time." },
      ],
    },
  },
  {
    title: "D. 3D-inspired character illustration",
    categoryId: "isometric-3d",
    themeId: "indigo",
    fields: {
      headline: "Ship With Confidence",
      subheadline: "Small steps, every week",
      scene:
        "A friendly stylised developer character stands on a small isometric platform beside a glowing release button, a tidy desk with a laptop and a coffee mug behind them, soft studio lighting from the upper left, a clean gradient backdrop and generous empty space at the top for the title.",
      subject: "a friendly developer character",
      labels: [],
      chips: [],
    },
  },
  {
    title: "E. Workplace meme",
    categoryId: "meme-humor",
    themeId: "midnight",
    fields: {
      headline: "When the build works locally",
      subheadline: "Production had other plans.",
      scene:
        "An overconfident developer leans back in an office chair with arms crossed and a smug grin, while behind them a wall monitor glows red with a failed deployment alert, colleagues peeking over a partition in disbelief, bright comic timing, exaggerated expressions.",
      subject: "an overconfident developer",
      labels: [],
      chips: [],
    },
  },
];
