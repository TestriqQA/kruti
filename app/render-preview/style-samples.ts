/**
 * One fixed spec per browser style with several layouts, for /render-preview:
 * every layout is drawn from the same words, so what differs is the design.
 *
 * Mock content only: no real person, brand or platform logo.
 */
import type { ImageSpec } from "@/lib/image-spec";

export const STYLE_SAMPLES: Record<string, { themes: string[]; fields: Partial<ImageSpec> }> = {
  "timeline-road": {
    themes: ["arctic", "sage", "indigo"],
    fields: {
      headline: "From Tester To Tech Lead",
      subheadline: "Six years, four turns I did not plan",
      nodes: ["Manual Testing", "First Automation Suite", "Owned The Release", "Leading The Team"],
      markers: ["2019", "2021", "2023", "2025"],
      notes: [
        "Learned the product one bug at a time",
        "Two hours of checks became ten minutes",
        "One person accountable for every ship",
        "Now I review decisions, not only code",
      ],
    },
  },
  iceberg: {
    themes: ["arctic", "teal", "midnight"],
    fields: {
      headline: "What A Smooth Launch Hides",
      subheadline: "The part nobody claps for",
      tip: ["Launch Day Post", "Happy Customers"],
      nodes: ["Forty Dry Runs", "A Written Rollback Plan", "Weekend Load Tests", "Two Features Cut"],
      sideLabels: ["They See", "You Do"],
    },
  },
  "sticky-notes": {
    themes: ["paper", "ember", "plum"],
    fields: {
      headline: "Notes To My Junior Self",
      subheadline: "Things I learned the slow way",
      nodes: ["Ask Sooner", "Write It Down", "Small Pull Requests", "Rest Is Work"],
      notes: [
        "Ten minutes stuck is long enough",
        "Memory is not documentation",
        "Nobody reviews a thousand lines well",
        "Tired code comes back as bugs",
      ],
    },
  },
  "code-snippet": {
    themes: ["arctic", "indigo", "teal"],
    fields: {
      headline: "One Index, 40x Faster",
      subheadline: "The query was fine, the table scan was not",
      code: {
        file: "orders.sql",
        lines: [
          "-- 4.2 seconds: reads every row",
          "SELECT id, total",
          "FROM orders",
          "WHERE customer_id = 42",
          "  AND status = 'open';",
          "",
          "CREATE INDEX idx_orders_customer",
          "  ON orders (customer_id, status);",
        ],
        focus: 6,
      },
    },
  },
  "typography-poster": {
    themes: ["paper", "indigo", "ember"],
    fields: {
      headline: "Slow decisions cost more than wrong ones",
      emphasis: "Slow decisions",
      subheadline: "Most wrong turns can be undone by Friday",
    },
  },
};
