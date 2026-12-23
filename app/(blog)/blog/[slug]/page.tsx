import { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { blogPosts, getBlogPost, postModifiedDate } from "@/lib/blog-data";
import { absoluteUrl, OG_IMAGE_PATH } from "@/lib/site-url";
import { Clock, Tag, Calendar, User, ChevronRight } from "lucide-react";
import SignInButton from "@/components/SignInButton";
import PublicHeader from "@/components/home/PublicHeader";

interface Props {
  params: { slug: string };
}

export async function generateStaticParams() {
  return blogPosts.map((post) => ({ slug: post.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = getBlogPost(params.slug);
  if (!post) return { title: "Post Not Found" };

  // D-04: no `keywords` here on purpose. Google has ignored the meta keywords
  // tag since 2009 and it only advertises the target terms to competitors.
  // post.keywords is still used for on-page and internal-linking decisions.
  const url = absoluteUrl(`/blog/${post.slug}`);

  // NOTE: post.image covers are 2752x1536, not the 1200x630 declared below.
  // D-21 (generated share cards) is the proper fix and is still outstanding.
  const image = absoluteUrl(post.image || OG_IMAGE_PATH);

  return {
    title: `${post.title} - Kruti.io Blog`,
    description: post.description,
    authors: [{ name: post.author }],
    openGraph: {
      title: post.title,
      description: post.description,
      type: "article",
      publishedTime: post.date,
      // article:modified_time - how search engines learn a post was revised.
      modifiedTime: postModifiedDate(post),
      authors: [post.author],
      url,
      images: [{ url: image, width: 1200, height: 630, alt: post.title }],
    },
    twitter: {
      card: "summary_large_image",
      title: post.title,
      description: post.description,
      images: [image],
    },
    alternates: {
      canonical: url,
    },
  };
}

function renderMarkdown(content: string) {
  const lines = content.trim().split("\n");
  const elements: React.ReactNode[] = [];
  let listItems: string[] = [];
  let orderedItems: string[] = [];
  let key = 0;

  function flushList() {
    if (listItems.length > 0) {
      elements.push(
        <ul key={key++} className="list-disc break-words space-y-2.5 pl-6 mb-7 text-[17px] leading-[1.75] text-kx-ink/90 marker:text-kx-cobalt marker:font-semibold">
          {listItems.map((item, i) => (
            <li key={i} dangerouslySetInnerHTML={{ __html: formatInline(item) }} />
          ))}
        </ul>
      );
      listItems = [];
    }
    if (orderedItems.length > 0) {
      elements.push(
        <ol key={key++} className="list-decimal break-words space-y-2.5 pl-6 mb-7 text-[17px] leading-[1.75] text-kx-ink/90 marker:text-kx-cobalt marker:font-semibold">
          {orderedItems.map((item, i) => (
            <li key={i} dangerouslySetInnerHTML={{ __html: formatInline(item) }} />
          ))}
        </ol>
      );
      orderedItems = [];
    }
  }

  function formatInline(text: string): string {
    return text
      .replace(/\*\*(.+?)\*\*/g, '<strong class="font-semibold text-kx-head">$1</strong>')
      .replace(/\*(.+?)\*/g, "<em>$1</em>")
      .replace(/`(.+?)`/g, '<code class="rounded-md border border-kx-line bg-kx-wash px-1.5 py-0.5 text-[0.88em] text-kx-head">$1</code>');
  }

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed) {
      flushList();
      continue;
    }

    if (trimmed.startsWith("## ")) {
      flushList();
      elements.push(
        <h2 key={key++} className="font-kxd text-2xl sm:text-3xl font-semibold tracking-tight text-kx-head mt-14 mb-5 leading-[1.2]">
          {trimmed.slice(3)}
        </h2>
      );
    } else if (trimmed.startsWith("### ")) {
      flushList();
      elements.push(
        <h3 key={key++} className="font-kxd text-xl sm:text-[22px] font-semibold tracking-tight text-kx-head mt-10 mb-3 leading-snug">
          {trimmed.slice(4)}
        </h3>
      );
    } else if (trimmed.startsWith("#### ")) {
      flushList();
      elements.push(
        <h4 key={key++} className="font-kxd text-lg font-semibold tracking-tight text-kx-head mt-8 mb-2 leading-snug">
          {trimmed.slice(5)}
        </h4>
      );
    } else if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      if (orderedItems.length > 0) flushList();
      listItems.push(trimmed.slice(2));
    } else if (/^\d+\.\s/.test(trimmed)) {
      if (listItems.length > 0) flushList();
      orderedItems.push(trimmed.replace(/^\d+\.\s/, ""));
    } else {
      flushList();
      elements.push(
        <p
          key={key++}
          className="break-words text-[17px] leading-[1.75] text-kx-ink/90 mb-6"
          dangerouslySetInnerHTML={{ __html: formatInline(trimmed) }}
        />
      );
    }
  }

  flushList();
  return elements;
}

export default function BlogPostPage({ params }: Props) {
  const post = getBlogPost(params.slug);
  if (!post) notFound();

  const currentIndex = blogPosts.findIndex((p) => p.slug === post.slug);
  const relatedPosts = blogPosts.filter((_, i) => i !== currentIndex).slice(0, 3);

  // ── D-05 / S-03: Article + BreadcrumbList ─────────────────────────────────
  // Was BlogPosting; S-03 specifies Article. Both are valid schema.org types,
  // but matching the spec keeps the Rich Results expectations predictable.
  const canonical = absoluteUrl(`/blog/${post.slug}`);

  // S-03 asks for a Person author with a name, bio and LinkedIn URL, and says
  // explicitly not to use "Kruti.io Team". Every post currently carries exactly
  // that string, and the real author details are F-08, still with the founder.
  // So the type stays Organization until F-08 lands: a Person with no URL and a
  // placeholder name would be worse than an honest Organization credit.
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: post.title,
    description: post.description,
    image: absoluteUrl(post.image || OG_IMAGE_PATH),
    datePublished: post.date,
    dateModified: postModifiedDate(post),
    author: { "@type": "Organization", name: post.author },
    publisher: {
      "@type": "Organization",
      name: "Kruti.io",
      logo: { "@type": "ImageObject", url: absoluteUrl("/logo.png") },
    },
    mainEntityOfPage: canonical,
  };

  // Mirrors the visible breadcrumb trail rendered further down this page, which
  // is what S-03 requires - breadcrumb markup that disagrees with the visible
  // trail is a Rich Results error.
  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: absoluteUrl("/") },
      { "@type": "ListItem", position: 2, name: "Blog", item: absoluteUrl("/blog") },
      { "@type": "ListItem", position: 3, name: post.title, item: canonical },
    ],
  };

  return (
    <div className="flex-1 bg-kx-page font-kxb text-kx-ink antialiased">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />

      <PublicHeader />

      {/* Title band: the same aurora as the other public pages. It pulls itself
          up under the floating header, and leaves room below for the cover. */}
      <div
        className={`relative -mt-[80px] overflow-hidden border-b border-kx-line pt-32 sm:pt-36 ${
          post.image ? "pb-36 sm:pb-56" : "pb-12 sm:pb-16"
        }`}
      >
        <div className="kx-aurora pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="kx-grid-lines pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="relative mx-auto w-full max-w-[44rem] px-5 sm:px-8">
          {/* Breadcrumb */}
          <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm text-kx-muted">
            <Link
              href="/"
              className="flex-none rounded-md transition-colors hover:text-kx-cobalt focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kx-cobalt"
            >
              Home
            </Link>
            <ChevronRight className="h-3.5 w-3.5 flex-none" aria-hidden="true" />
            <Link
              href="/blog"
              className="flex-none rounded-md transition-colors hover:text-kx-cobalt focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kx-cobalt"
            >
              Blog
            </Link>
            <ChevronRight className="h-3.5 w-3.5 flex-none" aria-hidden="true" />
            <span aria-current="page" className="min-w-0 truncate font-medium text-kx-ink">{post.title}</span>
          </nav>

          <span className="mt-7 inline-flex items-center gap-2 rounded-full border border-kx-line bg-kx-surface px-3.5 py-1.5 text-[13px] font-semibold text-kx-navy kx-card-shadow">
            <Tag className="h-3.5 w-3.5 text-kx-cobalt" aria-hidden="true" />
            {post.category}
          </span>

          {/* Title */}
          <h1 className="mt-5 text-balance font-kxd text-[2rem] font-semibold leading-[1.1] tracking-[-0.03em] text-kx-head sm:text-[2.6rem] lg:text-5xl">
            {post.title}
          </h1>

          {/* Meta */}
          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-kx-muted">
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="h-4 w-4" aria-hidden="true" />
              {new Date(post.date).toLocaleDateString("en-US", {
                year: "numeric",
                month: "long",
                day: "numeric",
              })}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-4 w-4" aria-hidden="true" />
              {post.readTime}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <User className="h-4 w-4" aria-hidden="true" />
              {post.author}
            </span>
          </div>
        </div>
      </div>

      {/* Cover: sits over the bottom edge of the band. Only when the post has one. */}
      {post.image && (
        <div className="relative z-10 mx-auto -mt-24 w-full max-w-4xl px-5 sm:-mt-40 sm:px-8">
          <div className="overflow-hidden rounded-3xl border border-kx-line bg-kx-wash kx-float-shadow">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={post.image} alt="" decoding="async" className="aspect-[16/9] w-full object-cover" />
          </div>
        </div>
      )}

      {/* Article */}
      <article className="mx-auto w-full max-w-[44rem] px-5 pb-16 pt-12 sm:px-8 sm:pt-14">
        {/* Content */}
        <div className="prose-custom">{renderMarkdown(post.content)}</div>

        {/* Keywords/Tags */}
        <div className="mt-14 border-t border-kx-line pt-8">
          <div className="flex flex-wrap gap-2">
            {post.keywords.map((kw) => (
              <span
                key={kw}
                className="rounded-full border border-kx-line bg-kx-wash px-3.5 py-1.5 text-[13px] font-medium text-kx-muted"
              >
                {kw}
              </span>
            ))}
          </div>
        </div>
      </article>

      {/* CTA Banner */}
      <section className="mx-auto w-full max-w-4xl px-5 pb-20 sm:px-8 sm:pb-24">
        <div className="kx-deep-bg relative overflow-hidden rounded-[32px] px-6 py-12 text-center text-kx-deep-ink kx-float-shadow sm:px-14 sm:py-16">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundImage: "radial-gradient(rgb(255 255 255 / 0.1) 1px, transparent 1px)",
              backgroundSize: "22px 22px",
              maskImage: "radial-gradient(70% 70% at 50% 40%, #000 30%, transparent 100%)",
              WebkitMaskImage: "radial-gradient(70% 70% at 50% 40%, #000 30%, transparent 100%)",
            }}
          />
          <div className="relative mx-auto max-w-2xl">
            <h2 className="text-balance font-kxd text-3xl font-semibold leading-[1.1] tracking-[-0.03em] sm:text-4xl">
              Create Your LinkedIn Content with AI
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-kx-deep-muted sm:text-[17px]">
              Stop struggling with what to post. Kruti.io generates a full month of personalized
              LinkedIn content in minutes.
            </p>
            <div className="mt-8">
              <SignInButton
                className="inline-flex items-center justify-center gap-2.5 rounded-full bg-white px-7 py-3.5 text-[15px] font-semibold text-[#0B1226] shadow-[0_10px_30px_-10px_rgb(255_255_255/0.5)] transition-colors hover:bg-[#EAF1FF] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                Start your 7-day free trial
              </SignInButton>
            </div>
          </div>
        </div>
      </section>

      {/* Related Posts */}
      <section className="border-t border-kx-line bg-kx-wash py-16 sm:py-20">
        <div className="mx-auto w-full max-w-[1200px] px-5 sm:px-8">
          <h2 className="font-kxd text-3xl font-semibold tracking-[-0.03em] text-kx-head sm:text-4xl">
            More from the Blog
          </h2>
          <div className="mt-9 grid grid-cols-1 gap-5 md:grid-cols-3 md:gap-6">
            {relatedPosts.map((related) => (
              <Link
                key={related.slug}
                href={`/blog/${related.slug}`}
                className="group flex min-w-0 flex-col rounded-3xl border border-kx-line bg-kx-surface p-6 kx-card-shadow transition-all duration-200 hover:-translate-y-1 hover:border-kx-cobalt/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kx-cobalt sm:p-7"
              >
                <span className="inline-flex self-start rounded-full bg-kx-cobalt-tint px-3 py-1 text-[13px] font-semibold text-kx-cobalt">
                  {related.category}
                </span>
                <h3 className="mt-4 line-clamp-2 font-kxd text-lg font-semibold leading-snug tracking-tight text-kx-head transition-colors group-hover:text-kx-cobalt">
                  {related.title}
                </h3>
                <p className="mt-2.5 line-clamp-2 text-[15px] leading-relaxed text-kx-muted">
                  {related.description}
                </p>
                <span className="mt-auto inline-flex items-center gap-1 pt-5 text-sm font-semibold text-kx-cobalt">
                  Read article
                  <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
