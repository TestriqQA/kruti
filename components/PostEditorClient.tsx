"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Image as ImageIcon,
  Copy,
  CheckCircle,
  Loader2,
  Save,
  Hash,
  Clock,
  AlertCircle,
  ExternalLink,
  Upload,
  FileText,
  X,
  ZoomIn,
  Trash2,
  Wand2,
  Repeat2,
  Crop,
  Frame,
} from "lucide-react";
import { cn, getPostTypeColor } from "@/lib/utils";
import PostImage from "@/components/PostImage";
import { useToast } from "@/components/Toast";
import VariantModal, { Variant } from "@/components/VariantModal";
import RepurposeModal, { RepurposeResult } from "@/components/RepurposeModal";
import { useGeneration } from "@/components/GenerationProvider";
import { PREVIEW_TOOLS_ENABLED } from "@/lib/preview-tools";
import {
  getImageCategory,
  getImageCategoryColor,
  isResolvableImageStyle,
} from "@/lib/image-categories";
import LinkedInPostPreview from "@/components/LinkedInPostPreview";
import { useAutoSave } from "@/hooks/useAutoSave";
import { formatInTimeZone } from "date-fns-tz";
import { fromZonedTime } from "date-fns-tz";
import { assemblePostText, LINKEDIN_TEXT_LIMIT, WATERMARK_TEXT, parseStoredHashtags } from "@/lib/post-text";
import { parseImageHistory } from "@/lib/image-history";
import { raiseProfileGate } from "@/lib/profile-gate";
import { openUpgradeDialog, raiseProGate } from "@/lib/pro-gate";
import { usePlan } from "@/components/PlanProvider";
import {
  postScheduleKind,
  scheduleNote,
  needsAttention,
  unmetRequirements,
} from "@/lib/post-schedule";
import { describePublishError } from "@/lib/publish-error";
// The image-style PICKER was removed from this page: the category is chosen
// by the model from the post content and read server-side by
// /api/generate/image, so there is nothing here to set. It is still shown
// read-only under "Post image" on pre-production, because it is the single
// most useful thing to know when asking why an image came out as it did.
// Restoring the control means restoring the select, the
// handleImageStyleChange PATCH, and writing back to Post.imageStyle.

interface Post {
  id: string;
  title: string;
  body: string;
  hashtags: string | null;
  postType: string;
  style?: string | null;
  imageStyle?: string | null;
  status: string;
  scheduledAt: Date | string | null;
  imageUrl: string | null;
  carouselImages: string | null;
  imageHistory: string | null;
  documentUrl: string | null;
  documentName: string | null;
  imagePrompt: string | null;
  imageGenCount: number;
  weekNumber: number;
  humanModeOverride: boolean | null;
  customSignature: string | null;
  postedToLinkedIn: boolean;
  linkedinPostId: string | null;
  postError: string | null;
  plan: { strategy: string };
}

interface UserProfile {
  name: string | null;
  image: string | null;
  headline: string | null;
}


export default function PostEditorClient({
  post,
  postSignature,
  userProfile,
  userTimezone = "Asia/Kolkata",
  showWatermark = false,
  prevPostId = null,
  nextPostId = null,
  postIndex = null,
  postTotal = 0,
  profileComplete = true,
  isAdmin = false,
}: {
  post: Post;
  postSignature: string | null;
  userProfile: UserProfile;
  userTimezone?: string;
  showWatermark?: boolean;
  prevPostId?: string | null;
  nextPostId?: string | null;
  /** 1-based position of this post in the same ordered list prev/next walk. */
  postIndex?: number | null;
  postTotal?: number;
  /**
   * The one condition this screen cannot work out for itself, which decides
   * whether auto-publish will ever touch the post. It defaults to true so a
   * caller that does not pass it shows nothing rather than a false alarm.
   */
  profileComplete?: boolean;
  /** From the server: the client session arrives after the first render. */
  isAdmin?: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();

  /**
   * True once the header - and the navigation in it - has gone behind the
   * sticky toolbar, which is when the toolbar takes those controls over.
   *
   * Measured against the scroll container rather than the window: the dashboard
   * shell scrolls <main>, not the document, so window scroll events never fire
   * here.
   */
  const headerRef = useRef<HTMLDivElement>(null);
  const [navStuck, setNavStuck] = useState(false);

  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const scroller = el.closest("main");
    if (!scroller) return;

    // The toolbar is one row and the controls added below are sized to keep it
    // that way, so its height is a constant here and this threshold cannot
    // oscillate against its own effect.
    const TOOLBAR_H = 62;

    // Measured straight out of the scroll handler rather than inside a
    // requestAnimationFrame: rAF is starved whenever the page is not painting
    // - a background tab, a hidden pane - and the toolbar would then keep
    // whatever state it was last left in. Two reads of an already-computed
    // layout box are cheap, and React drops the re-render when the boolean has
    // not changed, so a scroll costs nothing per event.
    // The bar is sticky only from sm (640px) up; below that it stays in the
    // page flow, and turning "stuck" on would add rows to it and make the
    // page jump while scrolling.
    const pinnable = () => window.matchMedia("(min-width: 640px)").matches;
    const measure = () => {
      const top = scroller.getBoundingClientRect().top;
      setNavStuck(pinnable() && el.getBoundingClientRect().bottom <= top + TOOLBAR_H);
    };

    measure();
    scroller.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    return () => {
      scroller.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, []);
  // The account's plan, read from the database by the dashboard layout. On the
  // Free plan the text, schedule and publish controls work as they do on
  // Content Pro; the AI rewrite, variant, repurpose and media controls are
  // replaced by a notice, and their handlers open the upgrade dialog. The
  // server refuses each of those on its own, so this is presentation only.
  const { isFree } = usePlan();
  const [title, setTitle] = useState(post.title);
  const [body, setBody] = useState(post.body);
  const [status, setStatus] = useState(post.status);
  const [imageUrl, setImageUrl] = useState(post.imageUrl);
  // Persistent gallery of every generated/uploaded image set, so past results
  // stay reusable for free even after a reload or after the generation limit.
  const [generations, setGenerations] = useState<string[][]>(() => {
    const stored = parseImageHistory(post.imageHistory);
    if (stored.length > 0) return stored;
    // Backfill from the current image/carousel for posts created before history existed
    const seed: string[][] = [];
    try {
      const cur = post.carouselImages ? JSON.parse(post.carouselImages) : null;
      if (Array.isArray(cur) && cur.length > 0) seed.push(cur);
      else if (post.imageUrl) seed.push([post.imageUrl]);
    } catch {
      if (post.imageUrl) seed.push([post.imageUrl]);
    }
    return seed;
  });
  const [carouselImages, setCarouselImages] = useState<string[]>(() => {
    if (!post.carouselImages) return [];
    try {
      const a = JSON.parse(post.carouselImages);
      return Array.isArray(a) ? (a as string[]) : [];
    } catch {
      return [];
    }
  });
  const [carouselIndex, setCarouselIndex] = useState(0);
  const [cropping, setCropping] = useState(false);
  const [documentUrl, setDocumentUrl] = useState<string | null>(post.documentUrl);
  const [documentName, setDocumentName] = useState<string | null>(post.documentName);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  // true = Human Mode (default), false = AI Mode
  const [humanMode, setHumanMode] = useState<boolean>(post.humanModeOverride ?? true);
  // The mode being switched to while its rewrite runs. It becomes the post's
  // mode only together with the new text.
  const [pendingMode, setPendingMode] = useState<boolean | null>(null);
  const shownMode = pendingMode ?? humanMode;
  const [signature, setSignature] = useState(
    post.customSignature !== null ? (post.customSignature || "") : (postSignature || "")
  );

  /**
   * What the auto-post cron can see RIGHT NOW, which is the saved post and not
   * the form: typing a new date arms nothing until Save. handleSave finishes
   * with router.refresh(), so this prop is current again immediately after one.
   *
   * Until this existed, a post the 72-hour window had retired looked identical
   * to a healthy one on every screen - still "Scheduled", still in the upcoming
   * list - so nobody ever learned they had to reschedule it.
   */
  const scheduleKind = postScheduleKind(post);
  const scheduleHint = scheduleNote(post);
  // Everything auto-publish needs that this post does not have yet. Empty when
  // it is genuinely good to go, which is the only time the user should be left
  // to assume it is.
  const blockers = unmetRequirements(post, { profileComplete });
  // The stored failure, said in plain language, with LinkedIn's own words kept
  // behind a disclosure rather than shown to someone who cannot use them.
  const publishError = describePublishError(post.postError);

  // Schedule date/time state - display in user's configured timezone
  const initDate = post.scheduledAt ? new Date(post.scheduledAt) : null;
  const [scheduledDate, setScheduledDate] = useState(
    initDate ? formatInTimeZone(initDate, userTimezone, "yyyy-MM-dd") : ""
  );
  const [scheduledTime, setScheduledTime] = useState(
    initDate ? formatInTimeZone(initDate, userTimezone, "HH:mm") : "09:00"
  );

  const IMAGE_GEN_LIMIT: number = 2;
  const [generationsLeft, setGenerationsLeft] = useState(
    Math.max(0, IMAGE_GEN_LIMIT - (post.imageGenCount || 0))
  );
  // The server puts no limit on admins, so neither does this screen.
  const imageGenRemaining = isAdmin ? Infinity : generationsLeft;
  const [saving, setSaving] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  // Image generation runs in GenerationProvider, which sits above every page.
  // It used to be local state here, and that was the whole bug: navigating away
  // unmounted this component, so the spinner vanished while the request carried
  // on and the image landed minutes later with nothing to say it had.
  const {
    singleImagePostId,
    lastSingleImage,
    startSingleImageGeneration,
    cancelSingleImageGeneration,
    carouselPostId,
    lastCarousel,
    startCarouselGeneration,
    cancelCarouselGeneration,
  } = useGeneration();
  const generatingImage = singleImagePostId === post.id;
  const generatingCarousel = carouselPostId === post.id;
  // Read only where it is rendered, so production does no work for a panel
  // it will never draw. getImageCategory() always answers - an unset or
  // unrecognised value falls back to the default category - so the raw
  // stored value is shown alongside it rather than being papered over.
  // getImageCategory, not resolveImageCategory: the AI-route kill switch is a
  // server env var the client cannot see, so the client shows the stored style
  // and its declared renderer, and leaves routing to the server.
  const imageCategory = PREVIEW_TOOLS_ENABLED ? getImageCategory(post.imageStyle) : null;
  const imageStyleIsFallback = Boolean(imageCategory) && !isResolvableImageStyle(post.imageStyle);
  const [posting, setPosting] = useState(false);
  // True for the whole publish: the save it makes first, then the post itself.
  const [publishing, setPublishing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);
  // unknown: the request may or may not have reached LinkedIn (dropped
  // connection, a proxy error page). Shown as a warning, never as a failure:
  // "Failed" invites a retry, and a retry could post it twice.
  const [postResult, setPostResult] = useState<{ success: boolean; error?: string; unknown?: boolean } | null>(null);
  // No rewrite during a publish, nor right after one: until the refresh marks
  // the post as published, its text would still be replaced under a live post.
  const rewriteLocked = publishing || postResult?.success === true;
  /**
   * Why the last save was refused, when it was.
   *
   * handleSave used to ignore the response completely. fetch does not throw on
   * a 4xx, so a 403 fell straight through to "Post saved successfully": the
   * user got a green toast, nothing was written, the post stayed a draft, and
   * the cron never touched it because it only ever selects status "ready".
   * Arming a schedule on an incomplete profile answers 403 with the exact
   * gaps, and all of that was being thrown away.
   */
  const [saveError, setSaveError] = useState<{
    message: string;
    gaps: { label: string; hint: string }[];
  } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [framing, setFraming] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showPublishChecklist, setShowPublishChecklist] = useState(false);
  const [showUnpublishConfirm, setShowUnpublishConfirm] = useState(false);
  const [showModeConfirm, setShowModeConfirm] = useState(false);
  const [unpublishing, setUnpublishing] = useState(false);
  const [hashtags, setHashtags] = useState<string[]>(
    post.hashtags ? JSON.parse(post.hashtags) : []
  );
  // Version history - stores previous content before regeneration
  // Newest last. More than one, because a variant applied after a regenerate must
  // not cost the user the text they had before both.
  const [undoStack, setUndoStack] = useState<{ title: string; body: string; hashtags: string[]; humanMode: boolean }[]>([]);
  const previousVersion = undoStack[undoStack.length - 1] ?? null;
  // While an Undo is being saved: typing would be replaced by its result, and a
  // publish would send the text it is taking back.
  const [undoing, setUndoing] = useState(false);
  // An Undo that could not be saved leaves the server's writing mode unknown.
  const modeUnsavedRef = useRef(false);
  function keepForUndo() {
    const current = { ...latestTextRef.current, humanMode };
    setUndoStack((stack) => [...stack.slice(-4), current]);
  }
  // The text on screen right now. A regenerate takes many seconds, so what Undo
  // restores is read when the new text arrives, not when the request started.
  const latestTextRef = useRef({ title, body, hashtags });
  latestTextRef.current = { title, body, hashtags };
  // False once the user has left this post. A rewrite that arrives after that
  // is dropped: there would be no Undo for it. Leaving counts from the click,
  // because this page stays up for a second or two while the next one loads.
  const editorOpenRef = useRef(true);
  // The last Save request, so a rewrite can wait for one still in flight.
  const manualSaveRef = useRef<Promise<unknown> | null>(null);
  useEffect(() => {
    editorOpenRef.current = true;
    function handleLinkClick(e: MouseEvent) {
      if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
      if (link.origin === window.location.origin && link.pathname !== window.location.pathname) {
        editorOpenRef.current = false;
      }
    }
    document.addEventListener("click", handleLinkClick);
    return () => {
      document.removeEventListener("click", handleLinkClick);
      editorOpenRef.current = false;
    };
  }, []);
  function leaveTo(href: string) {
    editorOpenRef.current = false;
    router.push(href);
  }

  // Variant state
  const [variants, setVariants] = useState<Variant[]>([]);
  const [showVariants, setShowVariants] = useState(false);
  const [generatingVariants, setGeneratingVariants] = useState(false);
  // Repurpose state
  const [repurposeResults, setRepurposeResults] = useState<RepurposeResult[]>([]);
  const [showRepurpose, setShowRepurpose] = useState(false);
  const [generatingRepurpose, setGeneratingRepurpose] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);

  // Weekend detection
  const isWeekend = (() => {
    if (!scheduledDate) return false;
    const d = new Date(scheduledDate + "T00:00:00");
    return d.getDay() === 0 || d.getDay() === 6;
  })();

  // What LinkedIn counts: the whole text the publish sends (lib/post-text.ts),
  // not the body alone - the hook, hashtags, signature and watermark go too.
  const charCount = assemblePostText({ title, body, hashtags, signature, watermark: showWatermark }).length;
  const charLimit = LINKEDIN_TEXT_LIMIT;
  const overLimit = charCount > charLimit;

  async function handleSave() {
    await savePost();
  }

  /**
   * Saves the post. True only when the server took it.
   *
   * forPublish is the save "Post to LinkedIn" makes first: content only. The
   * publish sets the status itself, and sending the status and date here let a
   * refused schedule (a Ready post with a time already gone) block the save -
   * after which the publish went out with the text as last saved.
   */
  async function savePost(forPublish = false): Promise<boolean> {
    cancelAutoSave(); // Prevent race with auto-save
    setSaving(true);
    // What this save sends, for markSaved: keystrokes typed while it is in
    // flight are not in it, and must still be autosaved.
    const sent = { title, body, customSignature: signature === (postSignature || "") ? null : signature };
    try {
      // Combine date + time, convert from user's timezone to UTC
      let scheduledAt: string | null = null;
      if (scheduledDate) {
        const localDate = new Date(`${scheduledDate}T${scheduledTime || "09:00"}:00`);
        scheduledAt = fromZonedTime(localDate, userTimezone).toISOString();
      }

      const request = fetch(`/api/content/${post.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          body,
          hashtags,
          ...(forPublish ? {} : { status, scheduledAt }),
          humanModeOverride: humanMode,
          customSignature: signature === (postSignature || "") ? null : signature,
        }),
      });
      manualSaveRef.current = request.catch(() => null);
      const res = await request;

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setSaveError({
          message:
            data.error ||
            `The save was refused (HTTP ${res.status}). Nothing has been changed.`,
          gaps: Array.isArray(data.gaps) ? data.gaps : [],
        });
        toast(data.error || "Could not save this post", "error");
        // Published from another tab or by auto-publish: load that state, which
        // locks the text here.
        if (data.alreadyPublished) router.refresh();
        return false;
      }

      setSaveError(null);
      markSaved(sent); // Update auto-save's last-saved baseline
      setSaved(true);
      toast("Post saved successfully", "success");
      setTimeout(() => setSaved(false), 2000);
      router.refresh();
      return true;
    } catch {
      toast("Could not reach the server. Nothing was saved.", "error");
      return false;
    } finally {
      setSaving(false);
    }
  }

  /**
   * Regenerates the post's text, in newMode when the user is switching modes.
   * True only when a new version arrived and is on screen.
   */
  async function handleRegenerate(newMode?: boolean): Promise<boolean> {
    if (isFree) {
      openUpgradeDialog("AI rewrite");
      return false;
    }
    if (rewriteLocked) return false;
    editorOpenRef.current = true; // a click that led nowhere does not count as leaving
    setRegenerating(true);
    try {
      const res = await fetch("/api/generate/post", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId: post.id, ...(newMode !== undefined && { humanMode: newMode }) }),
      });
      // A proxy error page during a deploy is HTML, not JSON.
      const updated = await res.json().catch(() => ({}));
      // Refused for an incomplete profile: the popup explains it.
      if (raiseProfileGate(updated)) return false;
      // Refused for the Free plan: the upgrade dialog explains it.
      if (raiseProGate(updated, "AI rewrite")) return false;
      if (!res.ok || !updated.title || !updated.body) {
        // Rate limit, or the model failed: nothing changed, so
        // there is no new version to undo back from.
        toast(updated.error || "Couldn't regenerate this post. Please try again.", "error");
        return false;
      }
      const leftMessage = "You left the post before its new text was ready, so the post was not changed.";
      if (!editorOpenRef.current) {
        toast(leftMessage, "info");
        return false;
      }
      // The route only writes the text; saving it is up to the editor, so a
      // rewrite nobody is there to see can never replace the user's own text.
      const newText = { title: updated.title as string, body: updated.body as string };
      const tags: string[] | null = Array.isArray(updated.hashtags)
        ? updated.hashtags.filter((t: unknown): t is string => typeof t === "string")
        : null;
      // One retry on no answer or a proxy error, which a deploy can cause.
      const patchPost = async (fields: Record<string, unknown>) => {
        const send = () =>
          fetch(`/api/content/${post.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...fields, rewrite: true }),
          }).catch(() => null);
        const first = await send();
        return first && first.status < 500 ? first : send();
      };
      // An edit still being saved goes first, so it cannot land on top of the
      // new text. The Save button is off while the new text is being saved.
      await flushAutoSave();
      await manualSaveRef.current;
      if (!editorOpenRef.current) {
        toast(leftMessage, "info");
        return false;
      }
      setSaving(true);
      try {
        const save = await patchPost({
          ...newText,
          ...(tags && { hashtags: tags }),
          ...(typeof updated.imagePrompt === "string" && { imagePrompt: updated.imagePrompt }),
          ...(newMode !== undefined && { humanModeOverride: newMode }),
        });
        if (save?.status === 409) {
          // Published, or being published, while the text was being written.
          const refused = await save.json().catch(() => ({}));
          toast(refused.error || "This post is being published, so its text was not changed.", "error");
          router.refresh();
          return false;
        }
        const left = !editorOpenRef.current;
        if (left || !save?.ok) {
          // Left during the save, or the save failed. The post keeps the user's
          // own version, so put that back wherever the new one may be stored.
          const maybeStored = !save || save.ok || save.status >= 500;
          const restored =
            !maybeStored ||
            (await patchPost({
              ...latestTextRef.current,
              imagePrompt: post.imagePrompt,
              ...(newMode !== undefined && { humanModeOverride: humanMode }),
            }))?.ok;
          if (!restored) {
            // An empty saved baseline makes the next autosave, or leaving the
            // page, send the user's text again.
            markSaved({ title: "", body: "" });
            toast("We could not confirm which version of this post was saved. Reload the post and check its text.", "error");
          } else if (left) {
            toast(leftMessage, "info");
          } else {
            toast("The new text could not be saved, so your post was left as it was. Please try again.", "error");
          }
          return false;
        }
      } finally {
        setSaving(false);
      }
      keepForUndo();
      markSaved(newText);
      if (newMode !== undefined) setHumanMode(newMode);
      setTitle(newText.title);
      setBody(newText.body);
      // With the text: leaving the old ones on screen meant the next Save or
      // Publish wrote them back over the new set.
      if (tags) setHashtags(tags);
      toast("Post regenerated - click Undo to restore previous version", "success");
      router.refresh();
      return true;
    } catch {
      toast("Couldn't regenerate this post. Please check your connection and try again.", "error");
      return false;
    } finally {
      setRegenerating(false);
    }
  }

  /**
   * Puts the previous version back, on screen and on the server: text, hashtags
   * and writing mode together. Autosave sends no hashtags, so an Undo that only
   * changed the screen left the old text stored with the new version's hashtags.
   *
   * The server goes first: if the post is being published, nothing changes here
   * either, and the Undo is still there.
   */
  async function handleUndo() {
    if (!previousVersion || saving || regenerating || rewriteLocked) return;
    const prev = previousVersion;
    setSaving(true);
    setUndoing(true);
    try {
      // An autosave still on its way goes first, so it cannot land on top.
      await flushAutoSave();
      const request = fetch(`/api/content/${post.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: prev.title,
          body: prev.body,
          hashtags: prev.hashtags,
          ...((prev.humanMode !== humanMode || modeUnsavedRef.current) && { humanModeOverride: prev.humanMode }),
          rewrite: true,
        }),
      }).catch(() => null);
      manualSaveRef.current = request;
      const res = await request;
      if (res?.status === 409) {
        const refused = await res.json().catch(() => ({}));
        toast(refused.error || "This post is being published, so its text was not changed.", "error");
        router.refresh();
        return;
      }
      if (res?.ok) markSaved({ title: prev.title, body: prev.body });
      modeUnsavedRef.current = !res?.ok;
      setTitle(prev.title);
      setBody(prev.body);
      setHashtags(prev.hashtags);
      setHumanMode(prev.humanMode);
      setUndoStack((stack) => stack.slice(0, -1));
      if (res?.ok) {
        toast("Previous version restored", "success");
        router.refresh();
      } else {
        toast("Previous version restored - save to keep changes", "info");
      }
    } finally {
      setUndoing(false);
      setSaving(false);
    }
  }

  // Add a newly produced image set to the in-session gallery (server already
  // persisted it). Skips a duplicate of the most recent entry, caps the length.
  function pushGeneration(urls: string[]) {
    const group = urls.filter((u): u is string => typeof u === "string" && u.length > 0);
    if (group.length === 0) return;
    setGenerations((prev) => {
      const last = prev[prev.length - 1];
      const dupe = last && last.length === group.length && last.every((u, i) => u === group[i]);
      return dupe ? prev : [...prev, group].slice(-24);
    });
  }

  // After cropping in place, swap the active generation's URLs for the cropped ones
  // so the gallery thumbnail tracks the cropped result (mirrors the server update).
  function replaceActiveGeneration(oldGroup: string[], newGroup: string[]) {
    const next = newGroup.filter((u): u is string => typeof u === "string" && u.length > 0);
    if (next.length === 0) return;
    setGenerations((prev) => {
      const same = (a: string[], b: string[]) =>
        a.length === b.length && a.every((u, i) => u === b[i]);
      let replaced = false;
      const updated = prev.map((g) => {
        if (!replaced && same(g, oldGroup)) {
          replaced = true;
          return next;
        }
        return g;
      });
      if (!replaced) updated.push(next);
      return updated.slice(-24);
    });
  }

  // Reuse a previous generation (single image or full carousel). This is FREE -
  // no new generation is consumed - and it persists so the choice survives reload.
  async function restoreGeneration(group: string[]) {
    if (isFree) {
      openUpgradeDialog("Images and attachments");
      return;
    }
    const isCarousel = group.length > 1;
    setImageUrl(group[0]);
    setCarouselImages(isCarousel ? group : []);
    setCarouselIndex(0);
    setDocumentUrl(null);
    setDocumentName(null);
    try {
      const res = await fetch(`/api/content/${post.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageUrl: group[0],
          carouselImages: isCarousel ? group : null,
          documentUrl: null,
          documentName: null,
        }),
      });
      if (!res.ok) {
        // Nothing was saved: show the post as it really is.
        const data = await res.json().catch(() => ({}));
        if (!raiseProGate(data, "Images and attachments")) {
          toast(data.error || "Couldn't save that selection", "error");
        }
        router.refresh();
        return;
      }
      toast(isCarousel ? "Carousel restored" : "Image restored", "success");
      router.refresh();
    } catch {
      toast("Couldn't save that selection", "error");
    }
  }

  // Fire and forget: the provider owns the run, the pipeline and the toast.
  // The result comes back through lastSingleImage, applied by the effect below,
  // which is what lets it survive this component unmounting.
  /**
   * One media run at a time for a post. An image, a carousel and a framed photo
   * each replace the others when they are saved, so with two running together
   * whichever finished last silently won, and both generations were spent.
   */
  function otherMediaRunBusy(starting: "image" | "carousel"): boolean {
    const running = framing
      ? "Your photo is being framed."
      : starting === "image" && generatingCarousel
        ? "A carousel is being generated for this post."
        : starting === "carousel" && generatingImage
          ? "An image is being generated for this post."
          : null;
    if (!running) return false;
    toast(`${running} Wait for it to finish, then try again.`, "info");
    return true;
  }

  function handleGenerateImage() {
    if (isFree) {
      openUpgradeDialog("Image generation");
      return;
    }
    if (otherMediaRunBusy("image")) return;
    startSingleImageGeneration(post.id);
  }

  // Applies a finished run to the editor. Keyed on the result object rather
  // than a boolean so it runs exactly once per run - including the case where
  // the run finished while the user was on another page and this component is
  // only now mounting with the result already waiting.
  const appliedImageRef = useRef<unknown>(null);
  useEffect(() => {
    if (!lastSingleImage || lastSingleImage === appliedImageRef.current) return;
    if (lastSingleImage.postId !== post.id) return;
    appliedImageRef.current = lastSingleImage;

    if (lastSingleImage.imageUrl) {
      setImageUrl(lastSingleImage.imageUrl);
      pushGeneration([lastSingleImage.imageUrl]);
      // The server cleared the carousel with this save; so does the preview.
      setCarouselImages([]);
      setDocumentUrl(null);
      setDocumentName(null);
    }
    setGenerationsLeft(lastSingleImage.remaining);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastSingleImage, post.id]);

  // Same arrangement as the image run: the provider owns the stream, the
  // progress modal and the toast, so none of it dies when this page unmounts.
  function handleGenerateCarousel() {
    if (isFree) {
      openUpgradeDialog("Image generation");
      return;
    }
    if (otherMediaRunBusy("carousel")) return;
    startCarouselGeneration(post.id);
  }

  // Applies a finished carousel the same way, and for the same reason: the run
  // may well have completed while the user was looking at another page.
  const appliedCarouselRef = useRef<unknown>(null);
  useEffect(() => {
    if (!lastCarousel || lastCarousel === appliedCarouselRef.current) return;
    if (lastCarousel.postId !== post.id) return;
    appliedCarouselRef.current = lastCarousel;

    if (lastCarousel.images.length > 0) {
      setCarouselImages(lastCarousel.images);
      setCarouselIndex(0);
      setImageUrl(lastCarousel.images[0]);
      pushGeneration(lastCarousel.images);
      setDocumentUrl(null);
      setDocumentName(null);
    }
    if (lastCarousel.remaining !== null) setGenerationsLeft(lastCarousel.remaining);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastCarousel, post.id]);

  // Crop 1px off every side and re-encode (server-side via sharp). This strips the
  // C2PA / Content-Credentials metadata so the LinkedIn "CR" AI-content tag is gone.
  // Cropping is free - it never consumes an image generation.
  async function handleCropImages() {
    if (isFree) {
      openUpgradeDialog("Images and attachments");
      return;
    }
    setCropping(true);
    try {
      const res = await fetch("/api/images/crop", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId: post.id }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        if (raiseProGate(data, "Images and attachments")) return;
        toast(data.error || "Couldn't crop the image", "error");
        return;
      }
      if (Array.isArray(data.carouselImages) && data.carouselImages.length > 0) {
        const cropped: string[] = data.carouselImages;
        const prevGroup = carouselImages;
        setCarouselImages(cropped);
        setCarouselIndex((i) => Math.min(i, cropped.length - 1));
        setImageUrl(data.imageUrl ?? cropped[0]);
        replaceActiveGeneration(prevGroup, cropped);
        toast("Carousel cropped - the LinkedIn AI tag is removed", "success");
        router.refresh();
      } else if (data.imageUrl) {
        const oldUrl = imageUrl;
        setImageUrl(data.imageUrl);
        if (oldUrl) replaceActiveGeneration([oldUrl], [data.imageUrl]);
        toast("Image cropped - the LinkedIn AI tag is removed", "success");
        router.refresh();
      }
    } catch {
      toast("Couldn't crop the image. Please try again.", "error");
    } finally {
      setCropping(false);
    }
  }

  function handleCopy() {
    // The same text a publish sends, and the counter counts (lib/post-text.ts).
    const fullText = assemblePostText({ title, body, hashtags, signature, watermark: showWatermark });
    navigator.clipboard.writeText(fullText);
    setCopied(true);
    toast("Copied to clipboard", "success");
    setTimeout(() => setCopied(false), 2000);
  }

  function getPublishChecklist() {
    return [
      { label: "Post body has content", passed: body.trim().length > 20 },
      { label: `Within LinkedIn's ${charLimit.toLocaleString("en-IN")} characters (${charCount.toLocaleString("en-IN")} now)`, passed: !overLimit },
      // Not on the Free plan: images are part of Content Pro, so the line
      // would only ask for something the account cannot add.
      ...(isFree ? [] : [{ label: "Image attached", passed: !!imageUrl, optional: true }]),
      { label: "Hashtags added", passed: hashtags.length > 0, optional: true },
      { label: "Schedule date set", passed: !!scheduledDate, optional: true },
    ];
  }

  function handlePublishClick() {
    setShowPublishChecklist(true);
  }

  /**
   * A publish and a rewrite never overlap. The publish sends the text stored on
   * the server, and a rewrite replaces that text while it runs, so LinkedIn
   * could receive words the user has not seen.
   */
  async function handlePostToLinkedIn() {
    setShowPublishChecklist(false);
    if (regenerating || undoing || publishing) return;
    setPublishing(true);
    try {
      await publishPost();
    } finally {
      setPublishing(false);
    }
  }

  async function publishPost() {
    // Save first, then post. A refused save stops here: publishing would send
    // the text as last saved, without what is on screen.
    if (!(await savePost(true))) return;
    setPosting(true);
    setPostResult(null);
    try {
      const res = await fetch("/api/post-to-linkedin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId: post.id }),
      });
      // A proxy error page during a deploy is not JSON: read it as an unknown outcome.
      const data = await res.json().catch(() => null);
      if (!data) {
        // We cannot tell whether LinkedIn took the post. Never say it failed:
        // a retry could post it twice. Reload what the server recorded.
        setPostResult({ success: false, unknown: true });
        toast("We could not confirm whether the post went out. Check LinkedIn before trying again.", "error");
        router.refresh();
      } else if (data.success) {
        setPostResult({ success: true });
        setStatus("published");
        toast("Successfully posted to LinkedIn!", "success");
        router.refresh();
      } else if (data.alreadyPublished) {
        // The post is live. Showing a red "Failed to post" for it was telling
        // the user the opposite of the truth, and it is what most of the
        // "publishing is broken" reports turned out to be.
        setPostResult({ success: true });
        setStatus("published");
        toast("This post is already on LinkedIn.", "success");
        router.refresh();
      } else {
        setPostResult({ success: false, error: data.error });
        toast(`Failed to post: ${data.error || "LinkedIn did not accept the post."}`, "error");
      }
    } catch {
      // The connection dropped after the request left: LinkedIn may have the
      // post. The spinner used to stop with no message at all, and the user
      // clicked again.
      setPostResult({ success: false, unknown: true });
      toast("Connection lost while posting. Check LinkedIn before trying again - the post may already be there.", "error");
      router.refresh();
    } finally {
      setPosting(false);
    }
  }

  // Remove the post from LinkedIn and unlock it for editing + re-posting. Kruti
  // deletes the LinkedIn post itself (idempotent), so it works whether the post is
  // still live or the user already deleted it manually on LinkedIn.
  async function handleUnpublish() {
    setShowUnpublishConfirm(false);
    setUnpublishing(true);
    try {
      const res = await fetch(`/api/content/${post.id}/unpublish`, { method: "POST" });
      const data = await res.json();
      if (res.ok && data.success) {
        setPostResult(null);
        setStatus("draft");
        toast("Removed from LinkedIn - you can edit and post it again now", "success");
        router.refresh();
      } else if (data.requiresReauth) {
        toast(data.error || "Please sign out and sign in again to reconnect LinkedIn.", "error");
      } else {
        toast(data.error || "Couldn't remove the post from LinkedIn", "error");
      }
    } catch {
      toast("Couldn't remove the post from LinkedIn. Please try again.", "error");
    } finally {
      setUnpublishing(false);
    }
  }

  /** Runs from the confirmation: switching the mode rewrites the whole post. */
  async function handleToggleHumanMode() {
    setShowModeConfirm(false);
    if (isFree) {
      openUpgradeDialog("AI rewrite");
      return;
    }
    if (isPublished || regenerating || rewriteLocked) return;
    // The mode is saved together with the new text, so a rewrite that fails or
    // is abandoned leaves both as they were.
    const next = !humanMode;
    setPendingMode(next);
    await handleRegenerate(next);
    setPendingMode(null);
  }

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    if (isFree) {
      openUpgradeDialog("Image upload");
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("image", file);
      formData.append("postId", post.id);

      const res = await fetch("/api/upload/image", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (res.ok && data.imageUrl) {
        setImageUrl(data.imageUrl);
        pushGeneration([data.imageUrl]);
        setCarouselImages([]);
        setDocumentUrl(null);
        setDocumentName(null);
        toast("Image uploaded", "success");
        router.refresh();
      } else if (!raiseProGate(data, "Image upload")) {
        toast(data.error || "Upload failed", "error");
      }
    } catch {
      toast("Upload failed. Please try again.", "error");
    } finally {
      setUploading(false);
      // Reset input so same file can be re-selected
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  // A photo the user uploaded to this post, current or earlier: the one thing
  // "Frame this photo" can frame. The server picks the photo itself; this only
  // decides whether the button is worth showing.
  const uploadMark = `uploads/upload-${post.id}-`;
  const hasUploadedPhoto = (imageUrl ?? "").includes(uploadMark) || generations.some((g) => g.some((u) => u.includes(uploadMark)));

  async function handleFramePhoto() {
    if (isFree) {
      openUpgradeDialog("Image generation");
      return;
    }
    setFraming(true);
    try {
      const res = await fetch("/api/generate/photo-frame", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId: post.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.imageUrl) {
        setImageUrl(data.imageUrl);
        pushGeneration([data.imageUrl]);
        // The framed photo replaces a carousel or a PDF, as on the server.
        setCarouselImages([]);
        setDocumentUrl(null);
        setDocumentName(null);
        toast("Photo framed - click again for another design", "success");
        router.refresh();
      } else if (!raiseProfileGate(data) && !raiseProGate(data, "Image generation")) {
        toast(data.error || "Couldn't frame the photo", "error");
      }
    } catch {
      toast("Couldn't frame the photo. Please try again.", "error");
    } finally {
      setFraming(false);
    }
  }

  async function handleRemoveImage() {
    try {
      const res = await fetch(`/api/content/${post.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageUrl: null, carouselImages: null }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast(data.error || "Couldn't remove the image", "error");
        return;
      }
      setImageUrl(null);
      setCarouselImages([]);
      setCarouselIndex(0);
      toast("Image removed", "info");
      router.refresh();
    } catch {
      toast("Failed to remove image", "error");
    }
  }

  async function handleUploadDocument(e: React.ChangeEvent<HTMLInputElement>) {
    if (isFree) {
      openUpgradeDialog("PDF upload");
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingDoc(true);
    try {
      const formData = new FormData();
      formData.append("document", file);
      formData.append("postId", post.id);
      const res = await fetch("/api/upload/document", { method: "POST", body: formData });
      const data = await res.json();
      if (res.ok && data.documentUrl) {
        setDocumentUrl(data.documentUrl);
        setDocumentName(data.documentName);
        // A document replaces image media - reflect the server-side clear locally
        setImageUrl(null);
        setCarouselImages([]);
        setCarouselIndex(0);
        toast("PDF uploaded", "success");
        router.refresh();
      } else if (!raiseProGate(data, "PDF upload")) {
        toast(data.error || "PDF upload failed", "error");
      }
    } catch {
      toast("PDF upload failed. Please try again.", "error");
    } finally {
      setUploadingDoc(false);
      if (docInputRef.current) docInputRef.current.value = "";
    }
  }

  async function handleRemoveDocument() {
    try {
      const res = await fetch(`/api/content/${post.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ documentUrl: null, documentName: null }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast(data.error || "Couldn't remove the PDF", "error");
        return;
      }
      setDocumentUrl(null);
      setDocumentName(null);
      toast("PDF removed", "info");
      router.refresh();
    } catch {
      toast("Failed to remove PDF", "error");
    }
  }

  async function handleDelete() {
    setDeleting(true);
    try {
      const res = await fetch("/api/content/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", postIds: [post.id] }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.deleted === 0) {
          // Published from another tab or by auto-publish since this page loaded.
          toast("This post is already on LinkedIn, so it was not deleted.", "error");
          router.refresh();
          return;
        }
        toast("Post deleted", "info");
        router.push("/posts");
      } else {
        const data = await res.json();
        toast(data.error || "Failed to delete post", "error");
      }
    } catch {
      toast("Failed to delete post", "error");
    } finally {
      setDeleting(false);
      setShowDeleteConfirm(false);
    }
  }

  async function handleGenerateVariants() {
    if (isFree) {
      openUpgradeDialog("Post variants");
      return;
    }
    setGeneratingVariants(true);
    setShowVariants(true);
    setVariants([]);
    try {
      const res = await fetch("/api/generate/variants", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId: post.id }),
      });
      const data = await res.json();
      if (raiseProfileGate(data) || raiseProGate(data, "Post variants")) {
        setShowVariants(false);
        return;
      }
      if (data.variants) {
        setVariants(data.variants);
      } else {
        toast(data.error || "Failed to generate variants", "error");
        setShowVariants(false);
      }
    } catch {
      toast("Failed to generate variants", "error");
      setShowVariants(false);
    } finally {
      setGeneratingVariants(false);
    }
  }

  function handleVariantSelect(variant: Variant) {
    keepForUndo();
    setTitle(variant.title);
    setBody(variant.body);
    setHashtags(variant.hashtags);
    setShowVariants(false);
    toast("Variant applied - review and save, or click Undo to restore previous version", "success");
  }

  async function handleRepurpose() {
    if (isFree) {
      openUpgradeDialog("Repurposing");
      return;
    }
    setGeneratingRepurpose(true);
    setShowRepurpose(true);
    setRepurposeResults([]);
    try {
      const res = await fetch("/api/generate/repurpose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId: post.id }),
      });
      const data = await res.json();
      if (raiseProfileGate(data) || raiseProGate(data, "Repurposing")) {
        setShowRepurpose(false);
        return;
      }
      if (data.results) {
        setRepurposeResults(data.results);
      } else {
        toast(data.error || "Failed to repurpose content", "error");
        setShowRepurpose(false);
      }
    } catch {
      toast("Failed to repurpose content", "error");
      setShowRepurpose(false);
    } finally {
      setGeneratingRepurpose(false);
    }
  }

  // Close lightbox on Escape key
  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setLightboxOpen(false);
    }
    if (lightboxOpen) {
      document.addEventListener("keydown", handleKey);
      return () => document.removeEventListener("keydown", handleKey);
    }
  }, [lightboxOpen]);

  const isPublished = post.postedToLinkedIn;

  // Auto-save hook - only for unpublished posts
  const { status: autoSaveStatus, cancelAutoSave, markSaved, flushAutoSave } = useAutoSave({
    postId: post.id,
    title,
    body,
    customSignature: signature === (postSignature || "") ? null : signature,
    isPublished,
    onAlreadyPublished: (message) => {
      toast(message, "error");
      router.refresh();
    },
  });

  // Published while this page was open, here or from somewhere else: show the
  // text that went out, not an edit that came too late to be part of it.
  const wasPublishedRef = useRef(isPublished);
  useEffect(() => {
    if (isPublished && !wasPublishedRef.current) {
      setTitle(post.title);
      setBody(post.body);
      setHashtags(parseStoredHashtags(post.hashtags));
      setSignature(post.customSignature !== null ? post.customSignature || "" : postSignature || "");
    }
    wasPublishedRef.current = isPublished;
  }, [isPublished, post, postSignature]);

  const humanModeBg = shownMode ? "bg-brand" : "bg-edge";

  /**
   * The one thing worth saying at the top of this page: will this post go out,
   * and when. Read off the live schedule state rather than the saved record, so
   * it moves the moment you change the date below.
   *
   * "ready" is the status the auto-post cron actually selects on - a scheduled
   * draft sits there forever, which is the mistake this line exists to prevent.
   */
  const scheduleLine = (() => {
    if (post.postedToLinkedIn) {
      return "Published to LinkedIn. Remove it to edit and post again.";
    }
    if (!scheduledDate) {
      return "Not scheduled yet. Set a date below, or post it now.";
    }
    const when = new Date(`${scheduledDate}T${scheduledTime || "09:00"}`);
    const day = Number.isNaN(when.getTime())
      ? scheduledDate
      : when.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
    return status === "ready"
      ? `Goes out on its own on ${day} at ${scheduledTime}.`
      : `Set for ${day} at ${scheduledTime}, but it will not go out until the status is Ready.`;
  })();

  return (
    <div className="space-y-5">
      {/* Header. Moving between posts is navigation, so it lives up here with
          the title rather than in the bar of things you do to a post. */}
      <div ref={headerRef} className="pt-1">
        <button
          onClick={() => leaveTo("/posts")}
          className="ring-focus group flex h-9 items-center gap-2 rounded-control border border-edge bg-card px-3.5 text-[13.5px] font-semibold text-text shadow-lift transition-colors hover:border-brand-edge hover:bg-brand-tint hover:text-brand"
          title="Back to the list of all your posts"
        >
          <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
          All posts
        </button>

        <div className="mt-2 flex flex-wrap items-start justify-between gap-5">
          <div className="min-w-0">
            <h1 className="font-display text-[34px] font-bold leading-[1.1] tracking-[-0.03em] text-text">
              Edit post
            </h1>
            <p className="mt-2 max-w-3xl text-[15px] leading-relaxed text-text-2">
              {scheduleLine}
            </p>
          </div>

          <div className="flex flex-shrink-0 flex-col items-end gap-2.5">
            <span
              className={cn(
                "rounded-full border px-3 py-1 text-[12.5px] font-medium capitalize",
                getPostTypeColor(post.postType)
              )}
            >
              {post.style || post.postType}
            </span>

            {/* Steps through the same ordered list the posts page shows. The
                count is here because "Previous"/"Next" on their own never said
                what they moved between. */}
            <div className="flex items-stretch overflow-hidden rounded-control border border-edge bg-card shadow-lift [&>button]:px-2.5 sm:[&>button]:px-3.5">
              <button
                onClick={() => prevPostId && leaveTo(`/posts/${prevPostId}`)}
                disabled={!prevPostId}
                className="ring-focus flex h-9 items-center gap-1.5 px-3.5 text-[13.5px] font-semibold text-text transition-colors hover:bg-brand-tint hover:text-brand disabled:cursor-not-allowed disabled:bg-transparent disabled:text-text-3"
                title={prevPostId ? "Open the previous post" : "This is the first post"}
              >
                <ChevronLeft className="h-4 w-4" />
                Previous post
              </button>
              {postIndex && postTotal ? (
                <span
                  className="nums flex items-center border-x border-edge bg-card-muted px-3 text-[12.5px] font-medium text-text-2"
                  title="Your posts, in scheduled order"
                >
                  {postIndex} of {postTotal}
                </span>
              ) : null}
              <button
                onClick={() => nextPostId && leaveTo(`/posts/${nextPostId}`)}
                disabled={!nextPostId}
                className="ring-focus flex h-9 items-center gap-1.5 px-3.5 text-[13.5px] font-semibold text-text transition-colors hover:bg-brand-tint hover:text-brand disabled:cursor-not-allowed disabled:bg-transparent disabled:text-text-3"
                title={nextPostId ? "Open the next post" : "This is the last post"}
              >
                Next post
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
      {/* Published banner */}
      {isPublished && (
        <div className="flex items-center gap-3 bg-ok-tint border border-ok/30 rounded-control px-4 py-3">
          <CheckCircle className="w-5 h-5 text-ok flex-shrink-0" />
          <p className="text-sm text-ok flex-1">
            This post has been published to LinkedIn. Editing is disabled.
          </p>
          <button
            onClick={() => setShowUnpublishConfirm(true)}
            disabled={unpublishing}
            className="flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-control border border-ok/40 text-ok hover:bg-ok-tint disabled:opacity-70 transition-colors whitespace-nowrap"
            title="Remove this post from LinkedIn so you can edit and post it again"
          >
            {unpublishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Repeat2 className="w-4 h-4" />}
            {unpublishing ? "Removing..." : "Edit again"}
          </button>
        </div>
      )}

      {/* Unpublish confirmation */}
      {showUnpublishConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-card rounded-card shadow-lift-lg w-full max-w-sm p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-text">
              Remove from LinkedIn?
            </h3>
            <p className="text-sm text-text-2">
              This deletes the post from LinkedIn and unlocks it so you can edit and post it again.
              Re-posting creates a new LinkedIn post. This cannot be undone.
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowUnpublishConfirm(false)}
                className="text-sm px-4 py-2 rounded-control border border-edge text-text-2 hover:bg-card-muted transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleUnpublish}
                className="text-sm px-4 py-2 rounded-control bg-bad text-white hover:opacity-90 transition-colors"
              >
                Remove &amp; edit
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating toolbar: navigation + actions, stays in view while scrolling */}
      {/* Toolbar: only what you do to this post. Navigation moved to the
          header and deleting to Post details, which is what got this down to
          one row. */}
      <div className="z-30 flex flex-wrap items-center gap-2 rounded-card border border-edge bg-card/95 px-4 py-3 shadow-lift backdrop-blur-md sm:sticky sm:top-0">
        {/* Only while the header's copies are out of view, so the two are never
            both on screen saying the same thing. */}
        {navStuck && (
          <>
            <button
              onClick={() => leaveTo("/posts")}
              className="ring-focus group flex h-9 items-center gap-1.5 rounded-control border border-edge px-3 text-sm font-medium text-text transition-colors hover:border-brand-edge hover:bg-brand-tint hover:text-brand"
              title="Back to the list of all your posts"
            >
              <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
              All posts
            </button>

            <div className="flex items-stretch overflow-hidden rounded-control border border-edge">
              <button
                onClick={() => prevPostId && leaveTo(`/posts/${prevPostId}`)}
                disabled={!prevPostId}
                aria-label="Open the previous post"
                className="ring-focus flex h-9 items-center px-2.5 text-text transition-colors hover:bg-brand-tint hover:text-brand disabled:cursor-not-allowed disabled:bg-transparent disabled:text-text-3"
                title={prevPostId ? "Open the previous post" : "This is the first post"}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span
                className="nums flex items-center border-x border-edge bg-card-muted px-2.5 text-[12.5px] font-medium text-text-2"
                title="Your posts, in scheduled order"
              >
                {postIndex && postTotal ? `${postIndex} of ${postTotal}` : "Posts"}
              </span>
              <button
                onClick={() => nextPostId && leaveTo(`/posts/${nextPostId}`)}
                disabled={!nextPostId}
                aria-label="Open the next post"
                className="ring-focus flex h-9 items-center px-2.5 text-text transition-colors hover:bg-brand-tint hover:text-brand disabled:cursor-not-allowed disabled:bg-transparent disabled:text-text-3"
                title={nextPostId ? "Open the next post" : "This is the last post"}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <span className="h-5 w-px flex-shrink-0 bg-edge" aria-hidden />
          </>
        )}

        <button
          onClick={handleCopy}
          className="ring-focus flex h-9 items-center gap-1.5 rounded-control border border-edge px-3 text-sm text-text-2 transition-colors hover:border-brand-edge hover:text-text"
          title="Copy the post text to your clipboard"
        >
          {copied ? <CheckCircle className="w-4 h-4 text-ok" /> : <Copy className="w-4 h-4" />}
          {copied ? "Copied!" : "Copy text"}
        </button>

        <button
          onClick={handleRepurpose}
          disabled={generatingRepurpose}
          className="ring-focus flex h-9 items-center gap-1.5 rounded-control border border-edge px-3 text-sm text-text-2 transition-colors hover:border-brand-edge hover:text-text disabled:opacity-70"
          title={isFree ? "Repurposing is part of Content Pro" : "Rewrite this post for other platforms"}
        >
          {generatingRepurpose ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Repeat2 className="w-4 h-4" />
          )}
          Repurpose
          {isFree && (
            <span className="rounded-full bg-brand-tint px-1.5 py-0.5 text-[10px] font-semibold text-brand">
              Pro
            </span>
          )}
        </button>

        {/* Mirrors the Post Details dropdown - same state, so both stay in sync. */}
        <div className="flex items-center gap-2">
          <label htmlFor="toolbar-status" className="text-xs text-text-2">
            Status
          </label>
          <select
            id="toolbar-status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            disabled={post.postedToLinkedIn}
            className="select-field h-9 rounded-control border border-edge bg-card pl-3 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-brand/25 disabled:cursor-not-allowed disabled:opacity-50"
            title={
              post.postedToLinkedIn
                ? "Published posts cannot change status"
                : "Post status - click Save to apply"
            }
          >
            <option value="draft">Draft</option>
            <option value="ready">Ready (auto-post)</option>
            {status === "published" && <option value="published">Published</option>}
          </select>
        </div>

        <div className="flex-1" />

        {!isPublished && (
          <>
            {autoSaveStatus === "saving" && (
              <span className="flex items-center gap-1 text-xs text-text-3">
                <Loader2 className="w-3 h-3 animate-spin" />
                Saving...
              </span>
            )}
            {autoSaveStatus === "saved" && (
              <span className="flex items-center gap-1 text-xs text-ok">
                <CheckCircle className="w-3 h-3" />
                Saved
              </span>
            )}
            {autoSaveStatus === "error" && (
              <span className="flex items-center gap-1 text-xs text-bad">
                <AlertCircle className="w-3 h-3" />
                Save failed
              </span>
            )}
            <button
              onClick={handleSave}
              disabled={saving}
              className="ring-focus flex h-9 items-center gap-1.5 rounded-control border border-edge px-4 text-sm font-medium text-text-2 transition-colors hover:border-brand-edge hover:text-text disabled:opacity-70"
              title="Save your changes now"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : saved ? (
                <CheckCircle className="w-4 h-4" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {saved ? "Saved!" : "Save"}
            </button>
          </>
        )}

        {!post.postedToLinkedIn ? (
          <button
            onClick={handlePublishClick}
            disabled={posting || regenerating || undoing}
            className="btn-brand ring-focus flex h-9 items-center gap-2 rounded-control px-4 text-sm font-semibold disabled:cursor-not-allowed"
            title={regenerating ? "Wait for the new text before posting" : "Publish this post to LinkedIn now"}
          >
            {posting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
              </svg>
            )}
            {posting ? "Posting..." : "Post to LinkedIn"}
          </button>
        ) : (
          <a
            href={`https://www.linkedin.com/feed/update/${post.linkedinPostId ?? ""}`}
            target="_blank"
            rel="noopener noreferrer"
            className="ring-focus flex h-9 items-center gap-1.5 rounded-control border border-ok/30 bg-ok-tint px-4 text-sm text-ok transition-colors hover:bg-ok/15"
            title="Open this post on LinkedIn"
          >
            <CheckCircle className="w-4 h-4" />
            View on LinkedIn
            <ExternalLink className="w-3 h-3" />
          </a>
        )}
      </div>

      {/* Post result alerts */}
      {saveError && (
        <div className="bg-bad-tint border border-bad/30 rounded-control p-4 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-bad flex-shrink-0" />
          <div className="text-sm">
            <p className="font-semibold text-bad">Not saved</p>
            <p className="mt-1 text-bad">{saveError.message}</p>
            {saveError.gaps.length > 0 && (
              <>
                <ul className="mt-2 space-y-1 text-bad">
                  {saveError.gaps.map((g) => (
                    <li key={g.label}>
                      <span className="font-semibold">{g.label}</span> - {g.hint}
                    </li>
                  ))}
                </ul>
                <a
                  href="/settings"
                  className="ring-focus mt-2 inline-block font-semibold text-bad underline"
                >
                  Finish your profile in Settings
                </a>
              </>
            )}
          </div>
        </div>
      )}

      {postResult && (
        <div className={cn("rounded-control p-4 flex items-start gap-3", postResult.success ? "bg-ok-tint border border-ok/30" : postResult.unknown ? "bg-warn-tint border border-warn/30" : "bg-bad-tint border border-bad/30")}>
          {postResult.success ? (
            <CheckCircle className="w-5 h-5 text-ok flex-shrink-0" />
          ) : (
            <AlertCircle className={cn("w-5 h-5 flex-shrink-0", postResult.unknown ? "text-warn" : "text-bad")} />
          )}
          <p className={cn("min-w-0 break-words text-sm", postResult.success ? "text-ok" : postResult.unknown ? "text-warn" : "text-bad")}>
            {postResult.success
              ? "Successfully posted to LinkedIn!"
              : postResult.unknown
                ? "We could not confirm whether this post went out. Check your LinkedIn profile before posting it again, then reload this page."
                : `Failed to post: ${postResult.error}`}
          </p>
        </div>
      )}

      {/* Last auto-post error */}
      {publishError && !post.postedToLinkedIn && !postResult && (
        <div className="bg-bad-tint border border-bad/30 rounded-control p-4 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-bad flex-shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-medium text-bad">Auto-post could not publish this</p>
            <p className="text-xs text-bad mt-1">{publishError.message}</p>
            {publishError.detail && (
              <details className="mt-2">
                <summary className="ring-focus cursor-pointer text-[11px] font-semibold text-bad/80">
                  Technical details
                </summary>
                <p className="mt-1 break-words font-mono text-[10.5px] leading-snug text-bad/80">
                  {publishError.detail}
                </p>
              </details>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        {/* Editor */}
        <div className="lg:col-span-2 space-y-4">
          {/* Title */}
          <div>
            <label className="text-xs font-semibold text-text-2 uppercase tracking-wide mb-1.5 block">
              Post Hook / Opening Line
            </label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={isPublished}
              readOnly={regenerating || undoing}
              className={cn(
                "w-full px-4 py-3 border border-edge rounded-control text-sm font-medium focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand bg-card ",
                (isPublished || regenerating) && "bg-card-muted text-text-2 cursor-not-allowed"
              )}
              placeholder="Post hook..."
            />
          </div>

          {/* Body */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-text-2 uppercase tracking-wide">
                Post Body
              </label>
              <span
                title="Everything LinkedIn receives: hook, body, hashtags, signature and any watermark"
                className={cn("text-xs", overLimit ? "font-semibold text-bad" : charCount > charLimit * 0.9 ? "text-orange-500" : "text-text-3")}
              >
                {charCount} / {charLimit} with hook, hashtags &amp; signature
              </span>
            </div>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              disabled={isPublished}
              readOnly={regenerating || undoing}
              rows={14}
              className={cn(
                "w-full px-4 py-3 border border-edge rounded-control text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand resize-none bg-card ",
                (isPublished || regenerating) && "bg-card-muted text-text-2 cursor-not-allowed"
              )}
              placeholder="Post content..."
            />
          </div>

          {/* Hashtags Editor */}
          <div>
            <label className="text-xs font-semibold text-text-2 uppercase tracking-wide mb-1.5 flex items-center gap-1">
              <Hash className="w-3 h-3" />
              Hashtags
              <span className="font-normal text-text-3 ml-1">({hashtags.length})</span>
            </label>
            <div className="flex flex-wrap gap-2 mb-2">
              {hashtags.map((tag, i) => (
                <span
                  key={i}
                  className="group flex items-center gap-1 text-xs px-2.5 py-1 bg-brand-tint text-brand rounded-control"
                >
                  #{tag}
                  {!isPublished && (
                    <button
                      onClick={() => {
                        setHashtags((prev) => prev.filter((_, idx) => idx !== i));
                      }}
                      className="ml-0.5 opacity-100 lg:opacity-0 lg:group-hover:opacity-100 hover:text-bad transition-opacity"
                      title="Remove hashtag"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
            {!isPublished && (
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Add hashtag..."
                  className="flex-1 px-3 py-2 text-xs border border-edge rounded-control focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand bg-card"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      const input = e.currentTarget;
                      const value = input.value.trim().replace(/^#/, "").replace(/\s+/g, "");
                      if (value && !hashtags.includes(value)) {
                        setHashtags((prev) => [...prev, value]);
                        input.value = "";
                      }
                    }
                  }}
                />
                <button
                  onClick={(e) => {
                    const input = (e.currentTarget.previousElementSibling as HTMLInputElement);
                    const value = input.value.trim().replace(/^#/, "").replace(/\s+/g, "");
                    if (value && !hashtags.includes(value)) {
                      setHashtags((prev) => [...prev, value]);
                      input.value = "";
                    }
                  }}
                  className="px-3 py-2 text-xs font-medium border border-edge rounded-control hover:bg-card-muted transition-colors text-text-2"
                >
                  Add
                </button>
              </div>
            )}
          </div>

          {/* Post Signature Editor */}
          <div>
            <label className="text-xs font-semibold text-text-2 uppercase tracking-wide mb-1.5 block">
              Post Signature
            </label>
            <textarea
              value={signature}
              onChange={(e) => setSignature(e.target.value)}
              disabled={isPublished}
              rows={3}
              placeholder="Signature..."
              className={cn(
                "w-full px-4 py-3 border border-edge rounded-control text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand resize-none bg-card ",
                isPublished && "bg-card-muted text-text-2 cursor-not-allowed"
              )}
            />
          </div>

          {/* Actions - hidden for published posts */}
          {!isPublished && (
            isFree ? (
              <div className="flex flex-wrap items-center gap-3 p-3 bg-card-muted rounded-control border border-edge">
                <AlertCircle className="w-4 h-4 text-text-3 flex-shrink-0" />
                <p className="min-w-0 flex-1 text-sm text-text-2">
                  AI rewrites, variants and images are part of Content Pro.
                </p>
                <button
                  type="button"
                  onClick={() => openUpgradeDialog()}
                  className="ring-focus flex-shrink-0 rounded-control border border-brand-edge bg-brand-tint px-3 py-1.5 text-sm font-semibold text-brand transition-colors hover:bg-brand/15"
                >
                  See Content Pro
                </button>
              </div>
            ) : (
            <div className="flex items-center gap-3 flex-wrap">
              <button
                onClick={() => handleRegenerate()}
                disabled={regenerating || rewriteLocked}
                className="flex items-center gap-2 text-sm px-4 py-2 border border-edge rounded-control hover:bg-card-muted disabled:opacity-70 transition-colors"
              >
                {regenerating ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4 text-brand" />
                )}
                Regenerate Post
              </button>
              {previousVersion && (
                <button
                  onClick={handleUndo}
                  disabled={saving || regenerating || rewriteLocked}
                  className="flex items-center gap-1.5 text-sm px-3 py-2 border border-warn/30 text-warn rounded-control hover:bg-warn-tint disabled:opacity-70 transition-colors"
                  title="Restore previous version"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Undo
                </button>
              )}

              <button
                onClick={handleGenerateVariants}
                disabled={generatingVariants}
                className="flex items-center gap-2 text-sm px-4 py-2 border border-violet/30 text-violet rounded-control hover:bg-violet-tint disabled:opacity-70 transition-colors"
              >
                {generatingVariants ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Wand2 className="w-4 h-4" />
                )}
                Generate Variants
              </button>

              <button
                onClick={handleGenerateImage}
                disabled={generatingImage || generatingCarousel || framing || imageGenRemaining <= 0}
                className="flex items-center gap-2 text-sm px-4 py-2 border border-edge rounded-control hover:bg-card-muted disabled:opacity-70 transition-colors"
                title={imageGenRemaining <= 0 ? "Image generation limit reached for this post" : Number.isFinite(imageGenRemaining) ? `${imageGenRemaining} generation${imageGenRemaining === 1 ? "" : "s"} remaining` : "Generate a new AI image"}
              >
                {generatingImage ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ImageIcon className="w-4 h-4 text-brand" />
                )}
                {imageGenRemaining <= 0 ? "Limit Reached" : imageUrl ? "Regenerate Image" : "Generate Image"}
              </button>
            </div>
            )
          )}


          {/* Sits under the fields it previews, which is also what fills the
              column - it used to be below the whole grid, past a gap the size
              of a screen. */}
          <LinkedInPostPreview
            name={userProfile.name}
            image={userProfile.image}
            headline={userProfile.headline}
            title={title}
            body={body}
            hashtags={hashtags}
            postSignature={signature}
            imageUrl={imageUrl}
            carouselImages={carouselImages}
            documentName={documentUrl ? documentName || "Document.pdf" : null}
            watermark={showWatermark ? WATERMARK_TEXT : null}
          />
        </div>

        {/* Sidebar */}
        <div className="space-y-4">
          {/* Image Preview */}
          <div className="card overflow-hidden">
            <div className="p-4 border-b border-edge-soft flex items-center justify-between">
              <h3 className="font-display text-[15px] font-bold tracking-[-0.02em] text-text">Post image</h3>
              {imageUrl && (
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setLightboxOpen(true)}
                    className="p-1.5 text-text-3 hover:text-text hover:bg-card-muted rounded-control transition-colors"
                    title="View full size"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                  {!isPublished && (
                    <button
                      onClick={handleRemoveImage}
                      className="p-1.5 text-text-3 hover:text-bad hover:bg-bad-tint rounded-control transition-colors"
                      title="Remove image"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="p-4">
              {documentUrl ? (
                <div className="rounded-control border border-edge p-4 flex items-center gap-3 bg-card-muted dark:bg-white/[0.04]">
                  <div className="w-10 h-12 rounded bg-bad-tint flex items-center justify-center text-bad flex-shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-text truncate">
                      {documentName || "Document.pdf"}
                    </p>
                    <a
                      href={documentUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs text-brand hover:underline"
                    >
                      View PDF
                    </a>
                  </div>
                  {!isPublished && (
                    <button
                      onClick={handleRemoveDocument}
                      className="p-1.5 text-text-3 hover:text-bad hover:bg-bad-tint rounded-control transition-colors flex-shrink-0"
                      title="Remove PDF"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ) : carouselImages.length > 0 ? (
                <div>
                  <div className="relative aspect-square rounded-control overflow-hidden">
                    <PostImage
                      src={carouselImages[carouselIndex]}
                      alt={`Carousel slide ${carouselIndex + 1}`}
                      className="absolute inset-0 w-full h-full object-cover"
                      iconClassName="w-8 h-8"
                      label="Image no longer available"
                    />
                    <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-medium text-white">
                      <ImageIcon className="w-3 h-3" /> Carousel &middot; {carouselIndex + 1}/{carouselImages.length}
                    </span>
                    {carouselImages.length > 1 && (
                      <>
                        <button
                          onClick={() => setCarouselIndex((i) => (i > 0 ? i - 1 : carouselImages.length - 1))}
                          className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/45 hover:bg-black/65 text-white flex items-center justify-center"
                          title="Previous slide"
                        >
                          <ArrowLeft className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => setCarouselIndex((i) => (i < carouselImages.length - 1 ? i + 1 : 0))}
                          className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/45 hover:bg-black/65 text-white flex items-center justify-center"
                          title="Next slide"
                        >
                          <ArrowLeft className="w-4 h-4 rotate-180" />
                        </button>
                      </>
                    )}
                  </div>
                  <div className="flex items-center justify-center gap-1.5 mt-3">
                    {carouselImages.map((_, i) => (
                      <button
                        key={i}
                        onClick={() => setCarouselIndex(i)}
                        className={cn(
                          "h-1.5 rounded-full transition-all",
                          i === carouselIndex ? "w-5 bg-brand" : "w-1.5 bg-edge"
                        )}
                        aria-label={`Go to slide ${i + 1}`}
                      />
                    ))}
                  </div>
                </div>
              ) : imageUrl ? (
                <div
                  className="relative aspect-square rounded-control overflow-hidden cursor-pointer group"
                  onClick={() => setLightboxOpen(true)}
                >
                  <PostImage
                    src={imageUrl}
                    alt="Post image"
                    className="absolute inset-0 w-full h-full object-cover"
                    iconClassName="w-8 h-8"
                    label="Image no longer available"
                  />
                  <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                    <ZoomIn className="w-6 h-6 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow-lift-lg" />
                  </div>
                </div>
              ) : isFree ? null : (
                <div
                  className={cn(
                    "aspect-square rounded-control bg-card-muted border-2 border-dashed border-edge flex flex-col items-center justify-center transition-colors",
                    imageGenRemaining > 0 ? "cursor-pointer hover:bg-card-muted dark:hover:bg-white/[0.08]" : "opacity-60"
                  )}
                  onClick={imageGenRemaining > 0 ? handleGenerateImage : undefined}
                >
                  {generatingImage ? (
                    <>
                      <Loader2 className="w-8 h-8 text-brand animate-spin mb-2" />
                      <p className="text-xs text-text-2">Generating...</p>
                    </>
                  ) : imageGenRemaining <= 0 ? (
                    <>
                      <ImageIcon className="w-8 h-8 text-text-3 mb-2" />
                      <p className="text-xs text-text-2 text-center px-4">
                        Generation limit reached. Upload an image instead.
                      </p>
                    </>
                  ) : (
                    <>
                      <ImageIcon className="w-8 h-8 text-text-3 mb-2" />
                      <p className="text-xs text-text-2 text-center px-4">
                        Click to generate an AI image
                      </p>
                    </>
                  )}
                </div>
              )}

              {/* Free plan: no dropzone and none of the controls below. Media
                  already on the post keeps its preview and its Remove control
                  above; this notice sits under it, or stands in for the body
                  when the post has none. */}
              {isFree && (
                <div
                  className={cn(
                    "flex flex-col items-start gap-2.5 p-3 bg-card-muted rounded-control border border-edge",
                    (documentUrl || carouselImages.length > 0 || imageUrl) && "mt-3"
                  )}
                >
                  <p className="flex items-start gap-2 text-sm text-text-2">
                    <AlertCircle className="mt-0.5 w-4 h-4 text-text-3 flex-shrink-0" />
                    <span>Images, carousels and PDF attachments are part of Content Pro.</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => openUpgradeDialog("Images and attachments")}
                    className="ring-focus flex-shrink-0 rounded-control border border-brand-edge bg-brand-tint px-3 py-1.5 text-sm font-semibold text-brand transition-colors hover:bg-brand/15"
                  >
                    See Content Pro
                  </button>
                </div>
              )}

              {/* Previously generated images - reuse any past result for free */}
              {!isFree && !isPublished && generations.length > 0 && (
                <div className="mt-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-text-3 mb-1.5">
                    Previously generated &middot; tap to reuse (free)
                  </p>
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {generations.map((group, i) => {
                      const isCarousel = group.length > 1;
                      const active = isCarousel
                        ? carouselImages.length > 0 && carouselImages[0] === group[0]
                        : carouselImages.length === 0 && imageUrl === group[0];
                      return (
                        <button
                          key={`${group[0]}-${i}`}
                          type="button"
                          onClick={() => restoreGeneration(group)}
                          className={cn(
                            "relative flex-shrink-0 w-14 h-14 rounded-control overflow-hidden border-2 transition-colors",
                            active
                              ? "border-brand"
                              : "border-edge hover:border-edge dark:hover:border-white/25"
                          )}
                          title={isCarousel ? `Carousel - ${group.length} images` : "Single image"}
                        >
                          <PostImage
                            src={group[0]}
                            className="absolute inset-0 w-full h-full object-cover"
                            iconClassName="w-4 h-4"
                          />
                          {isCarousel && (
                            <span className="absolute bottom-0.5 right-0.5 inline-flex items-center gap-0.5 rounded bg-black/65 px-1 py-0.5 text-[9px] font-bold leading-none text-white">
                              <ImageIcon className="w-2.5 h-2.5" />
                              {group.length}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Upload / Replace buttons - hidden for published posts, and on
                  the Free plan (Content Pro features) */}
              {!isFree && !isPublished && (
                <>
                  <div className="mt-3 flex gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/gif,image/webp"
                      onChange={handleImageUpload}
                      className="hidden"
                    />
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploading || framing}
                      className="flex-1 flex items-center justify-center gap-1.5 text-xs px-3 py-2 border border-edge rounded-control hover:bg-card-muted disabled:opacity-70 transition-colors"
                    >
                      {uploading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Upload className="w-3.5 h-3.5 text-text-2" />
                      )}
                      {uploading ? "Uploading..." : imageUrl ? "Replace Image" : "Upload Image"}
                    </button>
                    <button
                      onClick={handleGenerateImage}
                      disabled={generatingImage || generatingCarousel || framing || imageGenRemaining <= 0}
                      className="flex-1 flex items-center justify-center gap-1.5 text-xs px-3 py-2 border border-edge rounded-control hover:bg-card-muted disabled:opacity-70 transition-colors"
                      title={imageGenRemaining <= 0 ? "Limit reached" : Number.isFinite(imageGenRemaining) ? `${imageGenRemaining} left` : "Regenerate image"}
                    >
                      {generatingImage ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 text-brand" />
                      )}
                      {generatingImage ? "Generating..." : imageGenRemaining <= 0 ? "Limit Reached" : imageUrl ? "Regenerate" : "AI Generate"}
                    </button>
                  </div>
                  {hasUploadedPhoto && (
                    <button
                      onClick={handleFramePhoto}
                      disabled={framing || uploading || generatingImage || generatingCarousel}
                      className="mt-2 w-full flex items-center justify-center gap-1.5 text-xs px-3 py-2 border border-edge rounded-control hover:bg-card-muted disabled:opacity-70 transition-colors"
                      title="Put your uploaded photo in a designed frame with a caption from this post"
                    >
                      {framing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Frame className="w-3.5 h-3.5 text-brand" />}
                      {framing ? "Framing your photo..." : "Frame this photo"}
                    </button>
                  )}
                  {/* Deliberately NOT behind PREVIEW_TOOLS_ENABLED. The only
                      other cancel lives inside the pipeline modal, which never
                      renders in production, so without this a user who starts a
                      run has no way out of it at all. */}
                  {generatingImage && (
                    <button
                      onClick={cancelSingleImageGeneration}
                      className="mt-2 w-full flex items-center justify-center gap-1.5 text-xs px-3 py-2 border border-red-200 text-red-600 rounded-control hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-900/30 transition-colors"
                      title="Stop generating - this will not use one of your generations"
                    >
                      <X className="w-3.5 h-3.5" />
                      Cancel image generation
                    </button>
                  )}
                  <button
                    onClick={handleGenerateCarousel}
                    disabled={generatingCarousel || generatingImage || framing || imageGenRemaining <= 0}
                    className="mt-2 w-full flex items-center justify-center gap-1.5 text-xs px-3 py-2 border border-brand-edge bg-brand-tint text-brand rounded-control hover:bg-brand/15 disabled:opacity-70 transition-colors"
                    title={imageGenRemaining <= 0 ? "Generation limit reached" : "Generate a carousel of 4 to 8 images"}
                  >
                    {generatingCarousel ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ImageIcon className="w-3.5 h-3.5" />
                    )}
                    {generatingCarousel
                      ? "Generating carousel..."
                      : carouselImages.length > 0
                      ? "Regenerate Carousel"
                      : "Carousel (4-8 images)"}
                  </button>
                  {generatingCarousel && (
                    <button
                      onClick={cancelCarouselGeneration}
                      className="mt-2 w-full flex items-center justify-center gap-1.5 text-xs px-3 py-2 border border-red-200 text-red-600 rounded-control hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-900/30 transition-colors"
                      title="Stop generating - this will not use one of your generations"
                    >
                      <X className="w-3.5 h-3.5" />
                      Cancel carousel generation
                    </button>
                  )}
                  {(imageUrl || carouselImages.length > 0) && (
                    <button
                      onClick={handleCropImages}
                      disabled={cropping}
                      className="mt-2 w-full flex items-center justify-center gap-1.5 text-xs px-3 py-2 border border-edge rounded-control hover:bg-card-muted disabled:opacity-70 transition-colors"
                      title="Remove the AI tag LinkedIn shows on generated images"
                    >
                      {cropping ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Crop className="w-3.5 h-3.5 text-text-2" />
                      )}
                      {cropping ? "Cropping..." : "Crop Images"}
                    </button>
                  )}
                  <input
                    ref={docInputRef}
                    type="file"
                    accept="application/pdf"
                    onChange={handleUploadDocument}
                    className="hidden"
                  />
                  <button
                    onClick={() => docInputRef.current?.click()}
                    disabled={uploadingDoc}
                    className="mt-2 w-full flex items-center justify-center gap-1.5 text-xs px-3 py-2 border border-edge rounded-control hover:bg-card-muted disabled:opacity-70 transition-colors"
                    title="Upload a PDF - published as a LinkedIn document (swipeable PDF carousel)"
                  >
                    {uploadingDoc ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-bad" />
                    )}
                    {uploadingDoc ? "Uploading PDF..." : documentUrl ? "Replace PDF" : "Upload PDF"}
                  </button>
                  <p className="text-[10px] text-text-3 mt-2 text-center">
                    JPG, PNG, GIF, WebP &middot; Max 5MB &middot; PDF &middot; Max 25MB
                  </p>
                  <p className={cn(
                    "text-[10px] mt-1 text-center",
                    imageGenRemaining <= 0 ? "text-warn" : "text-text-3"
                  )}>
                    {imageGenRemaining === Infinity
                      ? "Unlimited AI generations remaining"
                      : imageGenRemaining <= 0
                        ? "AI generation limit reached for this post"
                        : `${imageGenRemaining} of ${IMAGE_GEN_LIMIT} AI generation${IMAGE_GEN_LIMIT === 1 ? "" : "s"} remaining`}
                  </p>
                </>
              )}

              {/* Which style the posts model picked for this post. Read-only,
                  and pre-production only - it explains why a generated image
                  looks the way it does. Sits outside the document/image branch
                  above because the style is a property of the post either way. */}
              {imageCategory && (
                <div className="mt-3 border-t border-edge-soft pt-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-text-3 mb-1.5">
                    Image style
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={cn(
                        "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold",
                        getImageCategoryColor(post.imageStyle)
                      )}
                    >
                      {imageCategory.label}
                    </span>
                    <code className="text-[10px] text-text-3">{imageCategory.id}</code>
                  </div>
                  {imageStyleIsFallback ? (
                    <p className="text-[10px] text-warn mt-1.5 leading-relaxed">
                      {post.imageStyle
                        ? `Stored as "${post.imageStyle}", which is not a known style - using the default.`
                        : "No style stored on this post - using the default."}
                    </p>
                  ) : (
                    post.imageStyle !== imageCategory.id && (
                      <p className="text-[10px] text-text-3 mt-1.5 leading-relaxed">
                        Stored as <code>{post.imageStyle}</code>, which maps forward to this
                        style.
                      </p>
                    )
                  )}
                  <p className="text-[10px] text-text-3 mt-1.5">
                    {imageCategory.group} &middot; {imageCategory.genApproach} &middot;{" "}
                    {imageCategory.visualStyle} &middot; {imageCategory.renderer} renderer
                  </p>
                  <details className="mt-1.5 group">
                    <summary className="cursor-pointer select-none text-[11px] font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300">
                      <span className="group-open:hidden">What this style means</span>
                      <span className="hidden group-open:inline">Hide</span>
                    </summary>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-text-2">
                      <span className="font-semibold text-text-3">Brief: </span>
                      {imageCategory.briefGuidance}
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-text-2">
                      <span className="font-semibold text-text-3">Picture: </span>
                      {imageCategory.imageDirection}
                    </p>
                  </details>
                </div>
              )}
            </div>
          </div>

          {/* Post Details */}
          <div className="card p-4 space-y-3">
            <h3 className="font-display text-[15px] font-bold tracking-[-0.02em] text-text">Post details</h3>
            <div>
              <label className="text-xs text-text-2 mb-1 block">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="select-field w-full pl-3 pr-10 py-2 text-sm border border-edge rounded-control focus:outline-none focus:ring-2 focus:ring-brand/25 bg-card"
                disabled={post.postedToLinkedIn}
              >
                <option value="draft">Draft</option>
                <option value="ready">Ready (auto-post)</option>
                {status === "published" && <option value="published">Published</option>}
              </select>
            </div>
            {/* Auto-Publish Schedule */}
            <div>
              <label className="text-xs text-text-2 mb-1 flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                Auto-Publish Date & Time
              </label>
              <div className="flex gap-2">
                <input
                  type="date"
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                  disabled={post.postedToLinkedIn}
                  className="flex-1 px-2 py-1.5 text-xs border border-edge rounded-control focus:outline-none focus:ring-2 focus:ring-brand/25 disabled:opacity-50 bg-card"
                />
                <input
                  type="time"
                  value={scheduledTime}
                  onChange={(e) => setScheduledTime(e.target.value)}
                  disabled={post.postedToLinkedIn}
                  className="w-24 px-2 py-1.5 text-xs border border-edge rounded-control focus:outline-none focus:ring-2 focus:ring-brand/25 disabled:opacity-50 bg-card"
                />
              </div>
              <p className="text-[10px] text-text-3 mt-1">
                Timezone: {userTimezone.replace(/_/g, " ")}
              </p>
              {isWeekend && (
                <p className="text-xs text-warn mt-1 flex items-center gap-1">
                  <AlertCircle className="w-3 h-3" />
                  Weekend selected - posts may get less engagement
                </p>
              )}
              {!post.postedToLinkedIn && blockers.length > 0 && (
                <div className="bg-bad-tint border border-bad/30 rounded-control mt-2 px-3 py-2.5">
                  <p className="text-[11px] font-semibold text-bad">
                    {blockers.length === 1
                      ? "This will not auto-publish yet"
                      : `This will not auto-publish yet - ${blockers.length} things to fix`}
                  </p>
                  <ul className="mt-1.5 space-y-1.5">
                    {blockers.map((r) => (
                      <li key={r.label} className="flex items-start gap-1.5 text-[11px] leading-snug text-bad">
                        <span aria-hidden="true" className="mt-px flex-shrink-0">&#10007;</span>
                        <span>
                          <span className="font-semibold">{r.label}.</span> {r.fix}
                          {r.href && (
                            <>
                              {" "}
                              <a href={r.href} className="ring-focus font-semibold underline">
                                Open
                              </a>
                            </>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {scheduleHint && blockers.length === 0 && (
                <p
                  className={cn(
                    "mt-2 flex items-start gap-1.5 rounded-control px-2.5 py-2 text-[11px] leading-snug",
                    needsAttention(scheduleKind)
                      ? "bg-bad-tint text-bad"
                      : "bg-card-muted text-text-2"
                  )}
                >
                  <AlertCircle className="mt-px h-3 w-3 flex-shrink-0" />
                  <span>{scheduleHint}</span>
                </p>
              )}
            </div>
            {post.postedToLinkedIn && (
              <div className="flex items-center gap-2 text-xs text-brand bg-brand-tint px-2 py-1.5 rounded-control">
                <CheckCircle className="w-3.5 h-3.5" />
                Posted to LinkedIn
              </div>
            )}

            {/* Rare and irreversible, so it sits at the end of this card rather
                than in the toolbar next to Save - the same place Settings keeps
                account deletion. */}
            {!isPublished && (
              <div className="border-t border-edge pt-3">
                <button
                  onClick={() => setShowDeleteConfirm(true)}
                  className="ring-focus flex h-9 w-full items-center justify-center gap-1.5 rounded-control border border-bad/30 text-sm text-bad transition-colors hover:bg-bad-tint"
                  title="Delete this post permanently"
                >
                  <Trash2 className="w-4 h-4" />
                  Delete this post
                </button>
              </div>
            )}
          </div>

          {/* Content mode toggle: Human (default) ↔ AI. Not on the Free plan:
              all it does is start an AI rewrite, which is part of Content Pro.
              The stored mode is still sent with every save. */}
          {!isFree && (
          <div className="card p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold text-text">
                  {shownMode ? "Human Mode" : "AI Mode"}
                </p>
                <p className="text-xs text-text-2 mt-0.5">
                  {shownMode ? "Natural, human-written style" : "Standard AI-generated style"}
                </p>
              </div>
              <button
                onClick={() => setShowModeConfirm(true)}
                disabled={isPublished || regenerating || rewriteLocked}
                className={cn(
                  "w-12 h-6 rounded-full transition-colors relative flex items-center",
                  humanModeBg,
                  (isPublished || regenerating || rewriteLocked) && "opacity-50 cursor-not-allowed"
                )}
                title="Toggle Human / AI mode (regenerates this post)"
              >
                <span
                  className={cn(
                    "w-4 h-4 bg-white rounded-full shadow transition-transform mx-1",
                    shownMode ? "translate-x-6" : "translate-x-0"
                  )}
                />
              </button>
            </div>
            <p className="text-xs text-text-3 mt-2">
              {regenerating
                ? `Regenerating in ${shownMode ? "Human" : "AI"} mode...`
                : "Toggling regenerates this post in the selected mode."}
            </p>
          </div>
          )}
        </div>
      </div>

      {/* Lightbox Modal */}
      {lightboxOpen && imageUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setLightboxOpen(false)}
        >
          <button
            onClick={() => setLightboxOpen(false)}
            className="absolute top-4 right-4 p-2 bg-white/10 hover:bg-white/20 rounded-full text-white transition-colors"
          >
            <X className="w-6 h-6" />
          </button>
          <div
            className="relative max-w-4xl max-h-[90vh] w-full h-full"
            onClick={(e) => e.stopPropagation()}
          >
            <PostImage
              src={imageUrl}
              alt="Post image full view"
              className="absolute inset-0 w-full h-full object-contain"
              iconClassName="w-12 h-12"
              label="Image no longer available"
            />
          </div>
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex w-max items-center gap-3">
            <a
              href={imageUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 text-sm px-4 py-2 bg-white/10 hover:bg-white/20 text-white rounded-control transition-colors backdrop-blur-sm"
            >
              <ExternalLink className="w-4 h-4" />
              Open in New Tab
            </a>
            {/* Not on the Free plan: image upload is part of Content Pro. */}
            {!isFree && (
            <button
              onClick={() => {
                fileInputRef.current?.click();
                setLightboxOpen(false);
              }}
              className="flex items-center gap-1.5 text-sm px-4 py-2 bg-white/10 hover:bg-white/20 text-white rounded-control transition-colors backdrop-blur-sm"
            >
              <Upload className="w-4 h-4" />
              Upload New
            </button>
            )}
          </div>
        </div>
      )}

      {/* Variant Modal */}
      {showVariants && (
        <VariantModal
          variants={variants}
          loading={generatingVariants}
          onSelect={handleVariantSelect}
          onClose={() => setShowVariants(false)}
        />
      )}

      {/* Repurpose Modal */}
      {showRepurpose && (
        <RepurposeModal
          results={repurposeResults}
          loading={generatingRepurpose}
          onClose={() => setShowRepurpose(false)}
        />
      )}


      {/* Pre-publish Checklist Modal */}
      {showPublishChecklist && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-card rounded-card shadow-lift-lg w-full max-w-sm p-6 space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-brand-tint rounded-control flex items-center justify-center flex-shrink-0">
                <svg className="w-5 h-5 text-brand" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
                </svg>
              </div>
              <div>
                <h3 className="font-display text-lg font-bold text-text">Pre-publish Checklist</h3>
                <p className="text-xs text-text-2">Review before posting to LinkedIn</p>
              </div>
            </div>
            <div className="space-y-2">
              {getPublishChecklist().map((item) => (
                <div key={item.label} className="flex items-center gap-3 p-2.5 rounded-control bg-card-muted">
                  {item.passed ? (
                    <CheckCircle className="w-5 h-5 text-ok flex-shrink-0" />
                  ) : (
                    <AlertCircle className={cn("w-5 h-5 flex-shrink-0", item.optional ? "text-warn" : "text-bad")} />
                  )}
                  <span className={cn("text-sm", item.passed ? "text-text" : item.optional ? "text-warn" : "text-bad")}>
                    {item.label}
                    {!item.passed && item.optional && <span className="text-xs text-text-3 ml-1">(optional)</span>}
                  </span>
                </div>
              ))}
            </div>
            {!getPublishChecklist()[0].passed && (
              <p className="text-xs text-bad">Post body must have at least 20 characters to publish.</p>
            )}
            {overLimit && (
              <p className="text-xs text-bad">
                LinkedIn would refuse this post. Shorten it by {(charCount - charLimit).toLocaleString("en-IN")} characters.
              </p>
            )}
            <p className="text-xs text-center text-text-3 flex items-center justify-center gap-1">
              <svg className="w-3.5 h-3.5 text-ok flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" /></svg>
              Posted via LinkedIn&apos;s official API - safe &amp; compliant
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setShowPublishChecklist(false)}
                className="flex-1 py-2.5 border border-edge rounded-control text-sm font-medium text-text hover:bg-card-muted transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handlePostToLinkedIn}
                disabled={!getPublishChecklist().every((item) => item.optional || item.passed)}
                className="flex-1 py-2.5 bg-brand text-white rounded-control text-sm font-medium hover:bg-brand-hover transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
              >
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
                </svg>
                Publish Now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Writing mode confirmation */}
      {showModeConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="mode-confirm-title"
            className="bg-card rounded-card shadow-lift-lg w-full max-w-sm p-6 space-y-4"
          >
            <h3 id="mode-confirm-title" className="font-display text-lg font-bold text-text">
              Switch to {humanMode ? "AI" : "Human"} Mode?
            </h3>
            <p className="text-sm text-text-2">
              This rewrites the hook, body and hashtags of this post in {humanMode ? "AI" : "Human"} Mode.
              To get your current text back, click Undo before you leave this page.
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowModeConfirm(false)}
                className="text-sm px-4 py-2 rounded-control border border-edge text-text-2 hover:bg-card-muted transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleToggleHumanMode}
                className="text-sm px-4 py-2 rounded-control bg-brand text-white hover:opacity-90 transition-colors"
              >
                Switch and rewrite
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="bg-card rounded-card shadow-lift-lg w-full max-w-sm p-6 space-y-5">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 bg-bad-tint rounded-control flex items-center justify-center flex-shrink-0">
                <Trash2 className="w-5 h-5 text-bad" />
              </div>
              <div>
                <h3 className="font-display text-lg font-bold text-text">Delete this post?</h3>
                <p className="text-sm text-text-2 mt-1">
                  This action cannot be undone. The post and its generated image will be permanently removed.
                </p>
              </div>
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => setShowDeleteConfirm(false)}
                className="flex-1 py-2.5 border border-edge rounded-control text-sm font-medium text-text hover:bg-card-muted transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleDelete}
                disabled={deleting}
                className="flex-1 py-2.5 bg-bad text-white rounded-control text-sm font-medium hover:opacity-90 transition-colors disabled:opacity-70 flex items-center justify-center gap-2"
              >
                {deleting && <Loader2 className="w-4 h-4 animate-spin" />}
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
