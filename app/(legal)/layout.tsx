import LegalSidebar from "@/components/LegalSidebar";
import Footer from "@/components/Footer";
import PublicHeader from "@/components/home/PublicHeader";

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-kx-page font-kxb text-kx-ink antialiased">
      <PublicHeader />

      {/* A slim strip of the home page aurora, pulled up under the sticky glass
          header (80px tall) so the header has something behind it. Decoration only. */}
      <div className="relative -mt-[80px] h-44 overflow-hidden" aria-hidden="true">
        <div className="kx-aurora pointer-events-none absolute inset-0" />
        <div className="kx-grid-lines pointer-events-none absolute inset-0" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-b from-transparent to-kx-page" />
      </div>

      {/* Content.
          flex-col until md, then a row. LegalSidebar renders TWO navs - a
          vertical one for desktop (hidden md:block) and a horizontal pill strip
          for phones (md:hidden) - and both are flex items here. As a row at all
          widths, the phone strip sat BESIDE the article instead of above it and
          forced the page 121px wider than the viewport, so every legal page
          scrolled sideways on a phone. Stacking below md puts the strip where it
          was designed to go and lets the article take the full width.
          min-w-0 on the row stops a long unbroken token in the prose doing the
          same thing at desktop width. */}
      <div className="relative mx-auto -mt-16 flex w-full min-w-0 max-w-[1200px] flex-1 flex-col px-5 pb-20 sm:px-8 sm:pb-28 md:flex-row md:gap-8 lg:gap-10">
        <LegalSidebar />
        <main className="min-w-0 flex-1 rounded-3xl border border-kx-line bg-kx-surface p-6 kx-card-shadow sm:p-10">
          {children}
        </main>
      </div>

      <Footer />
    </div>
  );
}
