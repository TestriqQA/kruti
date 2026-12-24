interface LegalSectionProps {
  id: string;
  title: string;
  children: React.ReactNode;
}

export default function LegalSection({ id, title, children }: LegalSectionProps) {
  return (
    <section
      id={id}
      className="mt-8 scroll-mt-28 border-t border-kx-line pt-8 first:mt-0 first:border-0 first:pt-0"
    >
      <h2 className="mb-4 font-kxd text-xl font-semibold tracking-tight text-kx-head sm:text-2xl">
        {title}
      </h2>
      {/* Links and bold text are styled here once, so the pages do not repeat
          the classes. Text and info boxes are capped near 75 characters a
          line, so every block shares one right edge; a block marked data-wide
          (a table, a row of cards) keeps the full width. */}
      <div className="space-y-3 text-[15px] leading-relaxed text-kx-muted sm:text-base [&>*:not([data-wide])]:max-w-[64ch] [&_a:hover]:underline [&_a]:text-kx-cobalt [&_a]:underline-offset-4 [&_strong]:font-semibold [&_strong]:text-kx-ink">
        {children}
      </div>
    </section>
  );
}
