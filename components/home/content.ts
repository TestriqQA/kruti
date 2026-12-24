/**
 * Words and sample data for the public home page.
 *
 * Prices mirror what checkout charges (PRICE in hooks/useCheckout.ts,
 * ORDER_AMOUNTS in lib/billing.ts) and the limits mirror lib/post-quota.ts
 * (FREE_POST_LIMIT, POST_LIMIT_PER_CYCLE): change them together.
 * Nothing here is an invented customer, logo or review. The sample images in
 * public/home were drawn by Kruti's own image renderer; the numbers inside the
 * chart samples are illustrative, and the gallery says so.
 */

export const navLinks = [
  { href: "#how", label: "How it works" },
  { href: "#features", label: "Features" },
  { href: "#styles", label: "Image styles" },
  { href: "#pricing", label: "Pricing" },
  { href: "#faq", label: "FAQ" },
  { href: "/blog", label: "Blog" },
  { href: "/contact", label: "Contact" },
];

/** Real output of Kruti's image renderer, saved as static files. All 1:1. */
export const sampleImages = [
  { src: "/home/flowchart.webp", style: "Flowchart", alt: "Flowchart image: The Clean Handoff, three steps" },
  { src: "/home/playbook.webp", style: "Checklist", alt: "Checklist image: Before Kick-off, three checks" },
  { src: "/home/quote.webp", style: "Quote card", alt: "Quote card image about team updates" },
  { src: "/home/chart.webp", style: "Data chart", alt: "Bar chart image: replies per weekly update" },
  { src: "/home/mindmap.webp", style: "Mind map", alt: "Mind map image: A Good Kick-off" },
  { src: "/home/beforeafter.webp", style: "Before and after", alt: "Before and after image: Standup, Rebuilt" },
  { src: "/home/infographic.webp", style: "Infographic", alt: "Infographic image: Why Projects Slip" },
  { src: "/home/donut.webp", style: "Donut chart", alt: "Donut chart image with a sample figure" },
] as const;

/** The sample week used across the page: a project manager posting Mon / Wed / Fri at 9:00 AM. */
export const sampleDays = [
  {
    day: "Monday",
    short: "Mon",
    title: "A simple way to improve project handoffs",
    pillar: "Practical project lessons",
    format: "Tips",
    imageStyle: "Flowchart",
    image: "/home/flowchart.webp",
    when: "Mon, 9:00 AM",
    post: [
      "A project handoff can look complete until the first unexpected decision comes up.",
      "Before handing over a project, write down three things: what's done, what's still open, and who makes the next decision.",
      "That last line can save the new owner a round of messages. Give them a person to contact and a clear reason to reach out.",
      "What's one thing you always include in a handoff?",
    ],
  },
  {
    day: "Wednesday",
    short: "Wed",
    title: "A checklist to use before kicking off a project",
    pillar: "Planning and kick-offs",
    format: "Checklist",
    imageStyle: "Checklist",
    image: "/home/playbook.webp",
    when: "Wed, 9:00 AM",
    post: [
      "Most project problems are already visible on day one. We just don't look for them.",
      "Before any kick-off I check three things: who decides, what done looks like, and what we are not doing.",
      "Which of the three gets skipped most on your team?",
    ],
  },
  {
    day: "Friday",
    short: "Fri",
    title: "One change that made team updates easier to read",
    pillar: "Clear communication",
    format: "Story",
    imageStyle: "Quote card",
    image: "/home/quote.webp",
    when: "Fri, 9:00 AM",
    post: [
      "Our weekly updates used to open with what we did. Nobody read past the second line.",
      "We moved one sentence to the top: what we need from you this week.",
      "What goes first in your updates?",
    ],
  },
] as const;

export const steps = [
  {
    when: "Today",
    title: "Connect your LinkedIn profile",
    desc: "Tell Kruti what you want to achieve and how you want your posts to sound.",
  },
  {
    when: "This week",
    title: "Get a strategy and drafts",
    desc: "Kruti finds topics relevant to your expertise and goals, then turns them into a content strategy and posts you can edit.",
  },
  {
    when: "Every week after",
    title: "Keep publishing consistently",
    desc: "Kruti schedules your posts to publish automatically on LinkedIn. You can edit and save them before they go live.",
  },
] as const;

export const features = [
  { key: "posts", title: "30 posts every 30 days", desc: "Tips, stories, questions and how-tos, written in your voice. Every one is a draft you can edit, regenerate or rewrite." },
  { key: "strategy", title: "A strategy from your profile", desc: "Topics and content pillars built around your expertise, goals and audience, so each post has a reason to exist." },
  { key: "images", title: "Images and carousels for each post", desc: "Kruti picks an image style that fits what the post says, or builds a carousel. You can also upload your own photos and PDFs." },
  { key: "calendar", title: "A calendar you control", desc: "Choose your posting days and time. Move, edit or pause any post before it goes out." },
  { key: "publish", title: "Automatic publishing", desc: "Posts go to LinkedIn on schedule, or publish one yourself with a click." },
  { key: "newsletter", title: "Newsletter drafts", desc: "LinkedIn newsletter editions drafted from your strategy, ready for you to edit and send." },
] as const;

export const compareRows = [
  { topic: "Planning", without: "Deciding what to post, every time", with: "A strategy built from your profile and goals" },
  { topic: "Writing", without: "An hour or two for a single post", with: "30 drafts every 30 days, in your voice, yours to edit" },
  { topic: "Visuals", without: "Hunting for an image, or posting without one", with: "An image or carousel made for each post" },
  { topic: "Posting", without: "Remembering to post on the right day", with: "Published on the days and time you choose" },
] as const;

export const free = {
  name: "Free plan",
  price: "₹0",
  period: "no credit card needed",
  features: [
    "Personalized content strategy based on your LinkedIn profile and inputs",
    "30 AI-written text posts every 30 days",
    "Edit every post before it goes out",
    "Scheduling and automatic publishing to LinkedIn",
  ],
  note: 'Posts carry a "Post generated by Kruti.io" line. No images, uploads, AI rewrites, analytics or newsletters.',
} as const;

export const pro = {
  name: "Content Pro",
  priceIndia: "₹1,299",
  priceWorld: "$19",
  period: "/month",
  features: [
    "30 AI-generated posts every 30 days, in your voice",
    "Personalized content strategy based on your LinkedIn profile and goals",
    "AI images and carousels, plus uploads of your own photos and PDFs",
    "Content calendar with scheduling and automatic publishing to LinkedIn",
    "Post variants, regeneration and repurposing",
    "LinkedIn newsletter drafts",
    "No Kruti.io line on your posts",
  ],
} as const;

/** Rendered in the FAQ section AND emitted as FAQPage structured data: keep the text factual. */
export const faqs = [
  {
    q: "Is Kruti free?",
    a: "Kruti has a Free plan - no credit card needed. It gives you a personalized content strategy and 30 AI-written text posts every 30 days, with scheduling and automatic publishing to LinkedIn. Content Pro adds images, carousels, uploads, AI rewrites, post variants, analytics and newsletters for ₹1,299/month in India or $19/month for international customers. These are the current prices and may change in the future.",
  },
  {
    q: "What does Kruti use to decide what I should post?",
    a: "Kruti uses your LinkedIn profile and the goals, tone, and writing style you share to suggest topics and create your content strategy.",
  },
  {
    q: "Can I change a scheduled post?",
    a: "Yes. You can edit and save the text and the image or carousel before it goes live.",
  },
  {
    q: "What does Content Pro include?",
    a: "Up to 30 AI-generated posts every 30 days, a personalized content strategy, AI images and carousels, uploads of your own photos and PDFs, a content calendar with automatic publishing to LinkedIn, and newsletter drafts.",
  },
  {
    q: "Can I cancel anytime?",
    a: "Yes. Cancel from Settings at any time. You keep access until the end of the month you have paid for and are not charged again. See our Refund Policy for details.",
  },
] as const;
