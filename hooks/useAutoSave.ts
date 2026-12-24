"use client";

import { useEffect, useRef, useCallback, useState } from "react";

interface UseAutoSaveOptions {
  postId: string;
  title: string;
  body: string;
  customSignature: string | null;
  isPublished: boolean;
  /** The server refused an edit because the post is already on LinkedIn. */
  onAlreadyPublished?: (message: string) => void;
  debounceMs?: number;
}

export function useAutoSave({
  postId,
  title,
  body,
  customSignature,
  isPublished,
  onAlreadyPublished,
  debounceMs = 3000,
}: UseAutoSaveOptions) {
  const onAlreadyPublishedRef = useRef(onAlreadyPublished);
  onAlreadyPublishedRef.current = onAlreadyPublished;
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const savingRef = useRef(false);
  const mountedRef = useRef(false);
  const lastSavedRef = useRef({ title, body, customSignature });
  const isDirtyRef = useRef(false);
  // The values on screen now, for the save on leaving (see the unmount effect).
  const latestRef = useRef({ title, body, customSignature, isPublished });
  // The autosave request in flight, so the save on leaving goes after it and
  // an older text cannot land last.
  const pendingRef = useRef<Promise<unknown> | null>(null);
  latestRef.current = { title, body, customSignature, isPublished };

  const isDirty =
    title !== lastSavedRef.current.title || 
    body !== lastSavedRef.current.body || 
    customSignature !== lastSavedRef.current.customSignature;

  // Update isDirtyRef for beforeunload handler
  isDirtyRef.current = isDirty && !isPublished; // a published post cannot be saved, so do not warn

  // Cancel any pending auto-save timer
  const cancelAutoSave = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  /**
   * Mark content as saved (called after a manual save succeeds), with the
   * values that save SENT. Marking the values on screen instead counted
   * keystrokes typed while the save was in flight as saved, and cancelled the
   * autosave that would have sent them. A field the save did not send is left
   * out of `sent`, and keeps its last saved value.
   */
  const markSaved = useCallback(
    (sent?: { title: string; body: string; customSignature?: string | null }) => {
      lastSavedRef.current = sent
        ? { ...lastSavedRef.current, ...sent }
        : { title, body, customSignature };
      const l = latestRef.current;
      const changedSince =
        l.title !== lastSavedRef.current.title ||
        l.body !== lastSavedRef.current.body ||
        l.customSignature !== lastSavedRef.current.customSignature;
      if (!changedSince) cancelAutoSave();
      setStatus("idle");
    },
    [title, body, customSignature, cancelAutoSave]
  );

  // Perform the auto-save
  const doAutoSave = useCallback(
    async (currentTitle: string, currentBody: string, currentSignature: string | null) => {
      if (savingRef.current) return;
      if (
        currentTitle === lastSavedRef.current.title && 
        currentBody === lastSavedRef.current.body &&
        currentSignature === lastSavedRef.current.customSignature
      ) return;

      savingRef.current = true;
      setStatus("saving");
      try {
        const request = fetch(`/api/content/${postId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ 
            title: currentTitle, 
            body: currentBody,
            customSignature: currentSignature 
          }),
        });
        pendingRef.current = request.catch(() => null);
        const res = await request;

        if (res.ok) {
          lastSavedRef.current = { title: currentTitle, body: currentBody, customSignature: currentSignature };
          setStatus("saved");
          setTimeout(() => setStatus((s) => (s === "saved" ? "idle" : s)), 2000);
        } else {
          setStatus("error");
          const data = res.status === 409 ? await res.json().catch(() => null) : null;
          if (data?.alreadyPublished) onAlreadyPublishedRef.current?.(data.error);
        }
      } catch {
        setStatus("error");
      } finally {
        savingRef.current = false;
      }
    },
    [postId]
  );

  /**
   * Finishes all autosaving now: waits for a request in flight, then sends any
   * edit still waiting for its timer. A caller about to save other text calls
   * this first, so an older autosave cannot land on top of it.
   */
  const flushAutoSave = useCallback(async () => {
    cancelAutoSave();
    while (savingRef.current) await new Promise((r) => setTimeout(r, 50));
    const l = latestRef.current;
    if (!l.isPublished) await doAutoSave(l.title, l.body, l.customSignature);
  }, [cancelAutoSave, doAutoSave]);

  // Watch for content changes and schedule auto-save
  useEffect(() => {
    // Skip on mount
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }

    // Don't auto-save published posts
    if (isPublished) return;

    // Don't auto-save if nothing changed
    if (
      title === lastSavedRef.current.title && 
      body === lastSavedRef.current.body &&
      customSignature === lastSavedRef.current.customSignature
    ) return;

    // Clear existing timer and set new one
    cancelAutoSave();
    timerRef.current = setTimeout(() => {
      doAutoSave(title, body, customSignature);
    }, debounceMs);

    return () => cancelAutoSave();
  }, [title, body, customSignature, isPublished, debounceMs, cancelAutoSave, doAutoSave]);

  // Warn on page leave with unsaved changes
  useEffect(() => {
    function handleBeforeUnload(e: BeforeUnloadEvent) {
      if (isDirtyRef.current) {
        e.preventDefault();
      }
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, []);

  // Leaving the editor inside the 3-second wait (All posts, the previous/next
  // arrows, the sidebar) unmounts it, and the pending save was simply
  // cancelled: the last edit was lost with no warning, because beforeunload
  // does not fire on in-app navigation. Send it on the way out instead.
  // keepalive lets the request finish after the page has moved on.
  useEffect(() => {
    return () => {
      cancelAutoSave();
      const l = latestRef.current;
      const saved = lastSavedRef.current;
      if (l.isPublished) return;
      if (l.title === saved.title && l.body === saved.body && l.customSignature === saved.customSignature) return;
      const send = () =>
        fetch(`/api/content/${postId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: l.title, body: l.body, customSignature: l.customSignature }),
          keepalive: true,
        }).catch(() => {});
      (pendingRef.current ?? Promise.resolve()).then(send, send);
    };
  }, [cancelAutoSave, postId]);

  return { status, isDirty, cancelAutoSave, markSaved, flushAutoSave };
}
