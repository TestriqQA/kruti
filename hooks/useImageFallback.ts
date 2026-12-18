"use client";

import { useCallback, useState } from "react";

/**
 * Tracks whether an <img> failed to load, for components that swap in a
 * fallback (PostImage, Avatar).
 *
 * onError alone is not enough. The <img> is in the server-rendered HTML, so the
 * browser starts loading it before React hydrates; a dead URL (an expired
 * LinkedIn picture, a file already gone from storage - a fast 403) fails before
 * React has attached any handler, and the error event is never seen. The ref
 * catches that case: when React attaches to the element it checks whether the
 * image has already finished without any pixels (complete, naturalWidth 0).
 *
 * The failure is remembered per URL, so a new src (carousel prev/next, history
 * restore, a refreshed profile picture) gets a fresh try without a reset effect.
 */
export function useImageFallback(src?: string | null) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const failed = !!src && failedSrc === src;

  const onError = useCallback(() => setFailedSrc(src ?? null), [src]);

  // A new function per src, so React re-runs it when the URL changes. By then
  // the element holds the new src and is loading it (complete is false).
  const ref = useCallback(
    (el: HTMLImageElement | null) => {
      if (el && src && el.complete && el.naturalWidth === 0) setFailedSrc(src);
    },
    [src]
  );

  return { failed, ref, onError };
}
