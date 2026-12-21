"use client";

import { useImageFallback } from "@/hooks/useImageFallback";
import { ImageOff } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Post media that degrades gracefully. A file can be gone while the DB still holds its
 * URL: cleanup used to delete a post's old images (it no longer does, see
 * lib/image-cleanup.ts), an upload can fail, a file can be deleted by hand. A plain <img> would then show the
 * browser's broken-image icon, so this swaps in a designed "image no longer available"
 * tile on any load error.
 *
 * Deliberately NOT next/image: the optimizer fetches the source server-side, so a dead
 * blob fails before any client-side onError can run - the same reasoning as Avatar.tsx.
 *
 * `className` is applied to BOTH the <img> and the fallback so absolute-fill layouts
 * and fixed-size thumbnails both work, and overlay badges keep sitting correctly.
 */
export default function PostImage({
  src,
  alt = "",
  className,
  fallbackClassName,
  iconClassName = "w-5 h-5",
  label,
  loading,
  title,
}: {
  src?: string | null;
  alt?: string;
  className?: string;
  /**
   * Extra classes for the fallback tile only. For an <img> sized by its content
   * (max-h, no width), the tile has no content and would collapse to nothing.
   */
  fallbackClassName?: string;
  iconClassName?: string;
  /** Optional caption, for surfaces big enough to show it. */
  label?: string;
  loading?: "lazy" | "eager";
  title?: string;
}) {
  // Per URL, so one dead slide does not poison every slide shown after it.
  const { failed, ref, onError } = useImageFallback(src);

  if (src && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={alt}
        loading={loading}
        title={title}
        ref={ref}
        onError={onError}
        className={className}
      />
    );
  }

  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-1 bg-card-muted text-text-3",
        className,
        fallbackClassName
      )}
      role="img"
      aria-label="Image no longer available"
      title="Image no longer available"
    >
      <ImageOff className={iconClassName} />
      {label && <span className="px-2 text-center text-[10px] leading-tight">{label}</span>}
    </div>
  );
}
