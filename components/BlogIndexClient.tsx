"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import SignInButton from "@/components/SignInButton";
import PublicHeader, { PageIntro } from "@/components/home/PublicHeader";
import { CARD, FOCUS, Reveal, WRAP } from "@/components/home/ui";
import {
  Linkedin,
  X,
  Search,
  ArrowRight,
  ArrowUpRight,
  Clock,
  BookOpen,
  Target,
  Sparkles,
  BadgeCheck,
  PenLine,
  Zap,
  TrendingUp,
  UserCheck,
  Type,
  BarChart3,
  Flag,
  Wrench,
  Briefcase,
  DollarSign,
  type LucideIcon,
} from "lucide-react";

export type BlogCard = {
  slug: string;
  title: string;
  description: string;
  date: string;
  author: string;
  category: string;
  readTime: string;
  image?: string | null;
};

// ── Category → designed cover (gradient + icon) ───────────────────────────────
const categoryStyle: Record<string, { from: string; to: string; icon: LucideIcon }> = {
  Strategy: { from: "from-blue-500", to: "to-indigo-600", icon: Target },
  "AI & Technology": { from: "from-violet-500", to: "to-fuchsia-600", icon: Sparkles },
  "Personal Branding": { from: "from-rose-500", to: "to-pink-600", icon: BadgeCheck },
  "Content Creation": { from: "from-cyan-500", to: "to-blue-600", icon: PenLine },
  Productivity: { from: "from-emerald-500", to: "to-teal-600", icon: Zap },
  "Lead Generation": { from: "from-amber-500", to: "to-orange-600", icon: TrendingUp },
  "Profile Optimization": { from: "from-sky-500", to: "to-cyan-600", icon: UserCheck },
  Copywriting: { from: "from-fuchsia-500", to: "to-purple-600", icon: Type },
  Analytics: { from: "from-indigo-500", to: "to-blue-700", icon: BarChart3 },
  Leadership: { from: "from-orange-500", to: "to-rose-600", icon: Flag },
  "Tools & Reviews": { from: "from-teal-500", to: "to-emerald-600", icon: Wrench },
  Business: { from: "from-slate-600", to: "to-blue-700", icon: Briefcase },
  Sales: { from: "from-green-500", to: "to-emerald-600", icon: DollarSign },
};

function styleFor(category: string) {
  return categoryStyle[category] ?? { from: "from-blue-500", to: "to-indigo-600", icon: BookOpen };
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

function fmtDate(d: string) {
  return new Date(d).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
}

// ── Cover (gradient or image) ─────────────────────────────────────────────────
function Cover({ post, className = "", eager = false }: { post: BlogCard; className?: string; eager?: boolean }) {
  const s = styleFor(post.category);
  const Icon = s.icon;
  return (
    <div className={`relative overflow-hidden bg-gradient-to-br ${s.from} ${s.to} ${className}`}>
      {post.image ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={post.image}
          alt={post.title}
          loading={eager ? "eager" : "lazy"}
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
        />
      ) : (
        <>
          <div className="absolute inset-0 [background:radial-gradient(circle_at_25%_18%,rgba(255,255,255,0.4),transparent_55%)]" />
          <div className="absolute inset-0 opacity-[0.12] [background-image:linear-gradient(rgba(255,255,255,.9)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.9)_1px,transparent_1px)] [background-size:22px_22px]" />
          <Icon
            aria-hidden="true"
            className="absolute -bottom-5 -right-4 h-32 w-32 text-white/25 transition-transform duration-500 group-hover:rotate-3 group-hover:scale-110 motion-reduce:transition-none"
          />
        </>
      )}
      <span className="absolute left-4 top-4 inline-flex max-w-[calc(100%-2rem)] items-center gap-1.5 rounded-full border border-kx-line bg-kx-surface px-3 py-1 text-xs font-semibold text-kx-navy kx-card-shadow">
        <Icon aria-hidden="true" className="h-3.5 w-3.5 flex-none text-kx-cobalt" />
        <span className="truncate">{post.category}</span>
      </span>
    </div>
  );
}

const CARD_LINK = `group overflow-hidden ${CARD} transition-all duration-300 hover:-translate-y-1 hover:border-kx-cobalt/40 hover:kx-float-shadow motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${FOCUS}`;

function Avatar({ name, className = "h-8 w-8" }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`flex flex-none items-center justify-center rounded-full bg-kx-cobalt-tint text-xs font-bold text-kx-cobalt ${className}`}
    >
      {initials(name)}
    </span>
  );
}

// ── Card ──────────────────────────────────────────────────────────────────────
function PostCard({ post }: { post: BlogCard }) {
  return (
    <Link href={`/blog/${post.slug}`} className={`flex min-w-0 flex-col ${CARD_LINK}`}>
      <Cover post={post} className="aspect-[16/10]" />
      <div className="flex min-w-0 flex-1 flex-col p-6">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-kx-muted">
          <span>{fmtDate(post.date)}</span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5">
            <Clock aria-hidden="true" className="h-3.5 w-3.5" /> {post.readTime}
          </span>
        </div>
        <h3 className="mt-3 font-kxd text-xl font-semibold leading-snug tracking-tight text-kx-head transition-colors group-hover:text-kx-cobalt">
          {post.title}
        </h3>
        <p className="mt-2.5 line-clamp-2 flex-1 text-[15px] leading-relaxed text-kx-muted">{post.description}</p>
        <div className="mt-6 flex items-center gap-2.5 border-t border-kx-line pt-4">
          <Avatar name={post.author} />
          <span className="min-w-0 truncate text-sm font-medium text-kx-ink">{post.author}</span>
          <ArrowUpRight
            aria-hidden="true"
            className="ml-auto h-4 w-4 flex-none text-kx-muted transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-kx-cobalt"
          />
        </div>
      </div>
    </Link>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────
export default function BlogIndexClient({ posts }: { posts: BlogCard[] }) {
  const [active, setActive] = useState("All");
  const [query, setQuery] = useState("");

  const categories = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    posts.forEach((p) => {
      if (!seen.has(p.category)) {
        seen.add(p.category);
        out.push(p.category);
      }
    });
    return out;
  }, [posts]);

  const q = query.trim().toLowerCase();
  const matches = useMemo(
    () =>
      posts.filter(
        (p) =>
          (active === "All" || p.category === active) &&
          (q === "" ||
            p.title.toLowerCase().includes(q) ||
            p.description.toLowerCase().includes(q) ||
            p.category.toLowerCase().includes(q)),
      ),
    [posts, active, q],
  );

  const showFeatured = active === "All" && q === "";
  const featured = posts[0];
  const gridPosts = showFeatured ? matches.slice(1) : matches;

  return (
    <div className="min-h-screen bg-kx-page font-kxb text-kx-ink antialiased">
      <PublicHeader />

      <PageIntro
        eyebrow="Blog"
        title={
          <>
            Insights to grow your <span className="kx-gradient-text">LinkedIn presence</span>
          </>
        }
        lead="Strategy, AI, personal branding, and lead generation - practical playbooks to help you post consistently and build authority."
      >
        {/* Search */}
        <div
          className="mx-auto mt-9 flex h-14 max-w-xl items-center gap-3 rounded-full border border-kx-line bg-kx-surface pl-5 pr-2 kx-card-shadow transition-colors focus-within:border-kx-cobalt focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-kx-cobalt"
        >
          <Search aria-hidden="true" className="h-5 w-5 flex-none text-kx-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search articles…"
            aria-label="Search articles"
            className="h-full w-full min-w-0 bg-transparent text-base text-kx-ink outline-none placeholder:text-kx-muted [&::-webkit-search-cancel-button]:appearance-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className={`flex h-10 w-10 flex-none items-center justify-center rounded-full text-kx-muted transition-colors hover:bg-kx-wash hover:text-kx-ink ${FOCUS}`}
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Category filter */}
        <div
          role="group"
          aria-label="Filter articles by category"
          className="no-scrollbar -mx-5 mt-6 flex gap-2 overflow-x-auto px-5 py-1 sm:mx-auto sm:max-w-4xl sm:flex-wrap sm:justify-center sm:overflow-visible sm:px-0"
        >
          {["All", ...categories].map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setActive(c)}
              aria-pressed={active === c}
              className={`whitespace-nowrap rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${FOCUS} ${
                active === c
                  ? "border-kx-btn bg-kx-btn text-white"
                  : "border-kx-line bg-kx-surface text-kx-muted hover:border-kx-cobalt/50 hover:text-kx-ink"
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      </PageIntro>

      <div className={`${WRAP} py-12 sm:py-16`}>
        {/* Featured */}
        {showFeatured && featured && (
          <Link
            href={`/blog/${featured.slug}`}
            className={`mb-10 grid grid-cols-1 sm:mb-12 lg:grid-cols-2 ${CARD_LINK}`}
          >
            <Cover post={featured} eager className="aspect-[16/10] lg:aspect-auto lg:min-h-[420px]" />
            <div className="flex min-w-0 flex-col justify-center p-7 sm:p-10 lg:p-12">
              <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-kx-violet-tint px-3 py-1 text-xs font-semibold text-kx-violet">
                <Sparkles aria-hidden="true" className="h-3.5 w-3.5" /> Featured
              </span>
              <h2 className="mt-5 font-kxd text-[1.7rem] font-semibold leading-[1.15] tracking-[-0.03em] text-kx-head transition-colors group-hover:text-kx-cobalt sm:text-4xl">
                {featured.title}
              </h2>
              <p className="mt-4 line-clamp-3 text-base leading-relaxed text-kx-muted sm:text-[17px]">
                {featured.description}
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-x-3 gap-y-4 border-t border-kx-line pt-6">
                <Avatar name={featured.author} className="h-10 w-10" />
                <div className="min-w-0 text-sm">
                  <p className="truncate font-semibold text-kx-ink">{featured.author}</p>
                  <p className="text-kx-muted">
                    {fmtDate(featured.date)} · {featured.readTime}
                  </p>
                </div>
                <span className="ml-auto inline-flex items-center gap-1.5 text-sm font-semibold text-kx-cobalt">
                  Read article{" "}
                  <ArrowRight aria-hidden="true" className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </span>
              </div>
            </div>
          </Link>
        )}

        {/* Grid */}
        <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-1 sm:mb-8">
          <h2 className="min-w-0 font-kxd text-2xl font-semibold tracking-tight text-kx-head sm:text-3xl">
            {active !== "All" ? active : q ? "Search results" : "Latest articles"}
          </h2>
          <p aria-live="polite" className="text-[15px] text-kx-muted">
            {gridPosts.length} {gridPosts.length === 1 ? "article" : "articles"}
          </p>
        </div>
        {gridPosts.length > 0 ? (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 lg:gap-7">
            {gridPosts.map((p) => (
              <PostCard key={p.slug} post={p} />
            ))}
          </div>
        ) : (
          <div className={`flex flex-col items-center justify-center gap-3 px-6 py-20 text-center ${CARD}`}>
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-kx-cobalt-tint text-kx-cobalt">
              <Search aria-hidden="true" className="h-5 w-5" />
            </div>
            <p className="font-kxd text-xl font-semibold tracking-tight text-kx-head">No articles found</p>
            <p className="text-[15px] text-kx-muted">Try a different search or category.</p>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setActive("All");
              }}
              className={`mt-3 rounded-full border border-kx-line bg-kx-surface px-5 py-2.5 text-sm font-semibold text-kx-head kx-card-shadow transition-colors hover:border-kx-cobalt/50 ${FOCUS}`}
            >
              Reset filters
            </button>
          </div>
        )}
      </div>

      {/* CTA */}
      <section className="pb-20 sm:pb-28">
        <div className={WRAP}>
          <Reveal>
            <div className="kx-deep-bg relative overflow-hidden rounded-[32px] px-6 py-16 text-center text-kx-deep-ink kx-float-shadow sm:px-16 sm:py-20">
              <div aria-hidden="true" className="pointer-events-none absolute inset-0">
                <div
                  className="absolute inset-0"
                  style={{
                    backgroundImage: "radial-gradient(rgb(255 255 255 / 0.1) 1px, transparent 1px)",
                    backgroundSize: "22px 22px",
                    maskImage: "radial-gradient(70% 70% at 50% 40%, #000 30%, transparent 100%)",
                    WebkitMaskImage: "radial-gradient(70% 70% at 50% 40%, #000 30%, transparent 100%)",
                  }}
                />
                <div className="absolute -top-40 left-1/2 h-80 w-[36rem] max-w-full -translate-x-1/2 rounded-full bg-[#2563EB]/40 blur-3xl" />
                <div className="absolute -bottom-32 -left-16 h-72 w-72 rounded-full bg-[#6D4AE8]/30 blur-3xl" />
                <div className="absolute -bottom-32 -right-16 h-72 w-72 rounded-full bg-[#2563EB]/25 blur-3xl" />
              </div>
              <div className="relative mx-auto max-w-3xl">
                <h2 className="text-balance font-kxd text-3xl font-semibold leading-[1.08] tracking-[-0.03em] sm:text-5xl">
                  Ready to transform your LinkedIn presence?
                </h2>
                <p className="mx-auto mt-5 max-w-xl text-[17px] leading-relaxed text-kx-deep-muted sm:text-lg">
                  Generate a full month of AI-powered LinkedIn content in minutes. Try Kruti.io free for 7 days.
                </p>
                <SignInButton
                  className={`mt-9 inline-flex items-center justify-center gap-2.5 rounded-full bg-white px-7 py-3.5 text-[15px] font-semibold text-[#0B1226] shadow-[0_10px_30px_-10px_rgb(255_255_255/0.5)] transition-colors duration-200 hover:bg-[#EAF1FF] ${FOCUS}`}
                >
                  <Linkedin className="h-[18px] w-[18px]" /> Start free trial <ArrowRight className="h-4 w-4" />
                </SignInButton>
              </div>
            </div>
          </Reveal>
        </div>
      </section>
    </div>
  );
}
