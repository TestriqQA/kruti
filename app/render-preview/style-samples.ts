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
  "venn-matrix": {
    themes: ["arctic", "indigo", "teal"],
    fields: {
      headline: "Where Good Hires Come From",
      subheadline: "Either one alone will cost you a year",
      nodes: ["Can Do The Work", "Wants To Learn"],
      icons: ["build", "learning"],
      notes: ["Proof from a real project, not a quiz", "Asks why before asking how"],
      core: "Hire Them",
    },
  },
  "red-flags": {
    themes: ["paper", "ember", "clay"],
    fields: {
      headline: "Red Flags In A Job Post",
      subheadline: "Read these lines twice before you apply",
      nodes: ["We Are Like A Family", "Must Handle Pressure", "Salary Discussed Later", "Wear Many Hats"],
      notes: ["Saying no will feel personal", "The team is already short of people", "It is lower than you hope", "Three jobs on one payslip"],
    },
  },
  "starter-pack": {
    themes: ["ember", "plum", "citrus"],
    fields: {
      headline: "First-Time Manager Starter Pack",
      subheadline: "Tag someone who just got promoted",
      nodes: ["Back-To-Back Calls", "Cold Coffee", "A Book Never Finished", "37 Open Tabs"],
      icons: ["meeting", "coffee", "learning", "layers"],
    },
  },
  "notes-page": {
    themes: ["paper", "sage", "slate"],
    fields: {
      headline: "How I Run A Weekly Review",
      subheadline: "Thirty minutes every Friday, no slides",
      heroIcon: "checklist",
      nodes: ["Close Open Loops", "Read The Numbers", "Pick One Focus"],
      icons: ["checklist", "metrics", "target"],
      notes: ["Reply, delegate or delete", "Two figures, same two every week", "One outcome for the coming week"],
      core: "If it takes more than thirty minutes, the week was the problem",
    },
  },
  "notification-mockup": {
    themes: ["midnight", "indigo", "arctic"],
    fields: {
      headline: "How A Focus Hour Really Goes",
      subheadline: "Blocked in the calendar, never in real life",
      nodes: ["Focus Time Started", "Quick Question", "Meeting Moved To Now"],
      icons: ["schedule", "message", "alert"],
      notes: ["Notifications paused for one hour", "Sorry, will only take two minutes", "Everyone else is already in the call"],
    },
  },
  audiogram: {
    themes: ["arctic", "indigo", "berry"],
    fields: {
      headline: "On Saying No At Work",
      subheadline: "What I would tell my first-year self",
      bodyText: "Every yes you give to be polite is a no to the work you promised first.",
      emphasis: "a no to the work",
    },
  },
  "receipt-mockup": {
    themes: ["paper", "ember", "clay"],
    fields: {
      headline: "The Bill For One Weekly Meeting",
      subheadline: "Eight people, every Monday, for a year",
      nodes: ["Time In The Room", "Preparing Slides", "Follow-Up Notes", "Getting Back To Work"],
      icons: ["meeting", "presentation", "checklist", "focus"],
      markers: ["400 hours", "100 hours", "50 hours", "200 hours"],
      core: "750 hours",
    },
  },
  "editorial-cover": {
    themes: ["indigo", "paper", "steel"],
    fields: {
      headline: "The Quiet End Of The Cover Letter",
      subheadline: "Hiring managers now read your work first",
      heroIcon: "document",
      core: "The Hiring Issue",
      nodes: ["What A Portfolio Must Prove", "Three Questions That Replace It", "Why Referrals Still Win"],
      icons: ["portfolio", "question", "team"],
    },
  },
  "annotated-page": {
    themes: ["sage", "paper", "ink"],
    fields: {
      headline: "Why Small Teams Ship Faster",
      subheadline: "Notes on our last release",
      passage: [
        { text: "Four people shipped in six weeks what twelve had planned for two quarters.", mark: "Four people", note: "Fewer handovers, not more hours" },
        { text: "Nobody waited for a sign-off, because the person who decided was in the room.", mark: "in the room", note: "This is the real lever" },
        { text: "We cut two features in week one and no customer has asked for them since.", mark: "cut two features", note: "Hardest call, best call" },
      ],
    },
  },
  infographic: {
    themes: ["arctic", "ember", "indigo"],
    fields: {
      headline: "5 Checks Before You Ship",
      subheadline: "The short list I run before every release",
      heroIcon: "launch",
      nodes: ["Smoke Test The Build", "Check The Rollback", "Read The Logs", "Tell Support", "Watch For An Hour"],
      icons: ["approve", "iterate", "search", "message", "time"],
      notes: [
        "Open the five screens users see most",
        "Know the exact command to undo it",
        "Errors hide where nobody looks",
        "They hear about bugs before you do",
        "Most failures show up early",
      ],
      cards: ["10 Minutes", "No Surprises"],
    },
  },
  "data-chart": {
    themes: ["arctic", "indigo", "teal"],
    fields: {
      headline: "Where Our Bugs Come From",
      subheadline: "Six months of production incidents, sorted",
      heroIcon: "fix",
      chart: {
        kind: "bar",
        points: [
          { label: "Config", value: 42, display: "42" },
          { label: "Code", value: 27, display: "27" },
          { label: "Data", value: 19, display: "19" },
          { label: "Network", value: 8, display: "8" },
        ],
        note: "96 incidents, January to June",
      },
    },
  },
  "flowchart-framework": {
    themes: ["arctic", "sage", "teal"],
    fields: {
      headline: "How We Handle A Production Bug",
      subheadline: "The same path every time, day or night",
      heroIcon: "fix",
      nodes: ["Reproduce It", "Find The Cause", "Write The Test", "Fix And Ship"],
      icons: ["search", "question", "code", "launch"],
      notes: [
        "If you cannot see it, you cannot fix it",
        "Follow the logs, not the guesses",
        "It should fail before the fix",
        "Small change, reviewed, same day",
      ],
      cards: ["Calm", "Written Down"],
    },
  },
  "before-after": {
    themes: [
      "arctic",
      "ember",
      "indigo"
    ],
    fields: {
      headline: "Standup, Rebuilt",
      subheadline: "Same meeting, fifteen minutes shorter",
      heroIcon: "process",
      nodes: [
        "Round-Robin Updates",
        "Blockers Only"
      ],
      icons: [
        "team",
        "writing"
      ],
      notes: [
        "Everyone waits for their turn to speak",
        "Written first, then we talk about two"
      ],
      cards: []
    }
  },
  "quote-card": {
    themes: [
      "clay",
      "ink",
      "teal"
    ],
    fields: {
      headline: "On Shipping",
      subheadline: "Lesson from three platform rewrites",
      heroIcon: "insight",
      bodyText: "The rewrite was never the risk. Not deciding was.",
      emphasis: "Not deciding"
    }
  },
  "playbook-cover": {
    themes: [
      "sage",
      "ember",
      "indigo"
    ],
    fields: {
      headline: "Before You Ship",
      subheadline: "Five minutes that save a rollback",
      heroIcon: "checklist",
      nodes: [
        "Migration Applied",
        "Flags Default Off",
        "Rollback Tested",
        "Owner On Call"
      ],
      icons: [
        "data",
        "tooling",
        "iterate",
        "customer"
      ],
      cards: [
        "Save This",
        "5 Minutes"
      ]
    }
  },
  "photo-frame": {
    themes: ["sand", "ink", "clay"],
    fields: {
      headline: "Our First Team Offsite In Pune",
      subheadline: "Two days, one whiteboard, zero laptops",
      nodes: ["14 December 2026", "Pune", "Platform team"],
      icons: ["schedule", "map", "team"],
    },
  },
  "event-banner": {
    themes: [
      "teal",
      "indigo",
      "ember"
    ],
    fields: {
      headline: "Live Webinar: Hiring Without Regret",
      subheadline: "What 200 interviews taught me about saying no",
      heroIcon: "presentation",
      nodes: [
        "Thursday, 14 January",
        "6:00 PM IST",
        "On Zoom",
        "For First-Time Founders"
      ],
      icons: [
        "schedule",
        "time",
        "global",
        "audience"
      ],
      cards: [
        "Save Your Seat"
      ]
    }
  },
  "mind-map": {
    themes: ["plum", "teal", "sand"],
    fields: {
      headline: "What Makes A Senior Engineer",
      subheadline: "Only one of these is about code",
      heroIcon: "growth",
      nodes: ["Clear Writing", "Good Judgement", "Mentoring Others", "Owning Outcomes", "Deep Debugging"],
      icons: ["writing", "balance", "team", "target", "search"],
      cards: ["Not Years", "Habits"],
    },
  },
};

/** The charts data-chart draws besides bars, and the single figure it sets when a post has nothing to compare. */
export const CHART_SAMPLES: { themes: string[]; fields: Partial<ImageSpec> }[] = [
  {
    themes: ["ember", "sage", "midnight"],
    fields: {
      headline: "Followers After One Year Of Posting",
      heroIcon: "growth",
      chart: {
        kind: "line",
        points: [
          { label: "Jan", value: 400, display: "400" },
          { label: "Apr", value: 1100, display: "1.1K" },
          { label: "Jul", value: 2600, display: "2.6K" },
          { label: "Oct", value: 4100, display: "4.1K" },
          { label: "Dec", value: 7800, display: "7.8K" },
        ],
      },
    },
  },
  {
    themes: ["paper", "plum", "arctic"],
    fields: {
      headline: "How I Spend A Work Week",
      subheadline: "Meetings won, as usual",
      heroIcon: "time",
      chart: {
        kind: "donut",
        points: [
          { label: "Meetings", value: 45, display: "45%" },
          { label: "Coding", value: 30, display: "30%" },
          { label: "Reviews", value: 15, display: "15%" },
        ],
      },
    },
  },
  {
    themes: ["teal", "arctic", "midnight"],
    fields: {
      headline: "Faster After One Index",
      subheadline: "The query was fine, the scan was not",
      heroIcon: "speed",
      bodyText: "40x",
      cards: ["One Line", "No New Server"],
    },
  },
];

/** The other half of venn-matrix: four items on two axes draw as a 2x2 in the same three layout slots. */
export const MATRIX_SAMPLE: { themes: string[]; fields: Partial<ImageSpec> } = {
  themes: ["steel", "teal", "indigo"],
  fields: {
    headline: "What To Fix First",
    subheadline: "Sort the backlog before you start it",
    nodes: ["Quick Wins", "Big Bets", "Fill-Ins", "Time Sinks"],
    icons: ["speedup", "launch", "checklist", "time"],
    notes: ["Do these this week", "Plan these with care", "Only when there is a gap", "Say no, and say why"],
    axes: ["Effort", "Impact"],
    core: "Quick Wins",
  },
};

/** One carousel: cover, three points, the recap and the close, drawn in every deck design. */
export const DECK_SAMPLE: Partial<ImageSpec>[] = [
  {
    slideRole: "cover",
    headline: "Slow Queries Are Not Guesswork",
    subheadline: "For teams whose reports crawl and nobody knows why",
    heroIcon: "data",
    cards: ["3 steps"],
    core: "Anita Rao",
  },
  {
    slideRole: "point",
    headline: "Read The Plan First",
    bodyText: "The database already tells you where the time goes. Run the query with its plan before you change a line.",
    heroIcon: "search",
    nodes: ["Run Explain Analyze", "Find The Seq Scan", "Check Row Estimates"],
    icons: ["code", "search", "chart"],
  },
  {
    slideRole: "point",
    headline: "Fix One Thing",
    bodyText: "Change one index, then measure again. Two changes at once hide which one helped.",
    heroIcon: "tools",
    nodes: ["Add One Index", "Measure Again"],
    icons: ["data", "time"],
  },
  {
    slideRole: "point",
    headline: "Keep The Number",
    bodyText: "Write the before and after timings in the pull request, so the next person starts from facts.",
    heroIcon: "chart",
  },
  {
    slideRole: "recap",
    headline: "Quick Recap",
    heroIcon: "checklist",
    nodes: ["Read The Plan First", "Fix One Thing", "Keep The Number"],
  },
  {
    slideRole: "close",
    headline: "Measure, Then Touch The Code",
    bodyText: "What was your slowest query fix?",
    heroIcon: "target",
    cards: ["Save this for your next slow page"],
    core: "Anita Rao",
  },
];
