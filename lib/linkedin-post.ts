import { prisma } from "@/lib/prisma";
import { getValidAccessToken } from "@/lib/linkedin-token";
import { shouldShowWatermark } from "@/lib/subscription-check";
import { assemblePostText, LINKEDIN_TEXT_LIMIT, overLimitMessage, parseStoredHashtags } from "@/lib/post-text";
import { cleanInline } from "@/lib/format";
import { imagesToPdf } from "@/lib/images-to-pdf";
import { readLinkedFile } from "@/lib/storage";

/** Largest media read from storage for a publish: a 4K PNG, or a 25 MB uploaded PDF. */
const MAX_IMAGE_BYTES = 40 * 1024 * 1024;
const MAX_DOCUMENT_BYTES = 30 * 1024 * 1024;

/** The image type from its first bytes (we stored it, but the header is not kept). */
function imageContentType(bytes: Buffer): string {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  if (bytes.subarray(0, 3).toString("latin1") === "GIF") return "image/gif";
  return "image/png";
}

// Versioned LinkedIn REST APIs (documents + posts) require this month header.
// LinkedIn retires each version after about a year: 202610 ends on 15 Oct 2027
// (202601, used before, ends on 15 Jan 2027). Once it is retired, carousels and
// PDFs stop publishing. LINKEDIN_API_VERSION overrides it without a new build.
const LINKEDIN_VERSION = process.env.LINKEDIN_API_VERSION || "202610";

/**
 * Escape the Posts API "little text" reserved characters so literal post text can
 * never parse as a mention/template (unescaped ( ) [ ] { } @ etc. can 400 or render
 * wrong). '#' is deliberately NOT escaped so hashtags keep working. Only used for
 * the versioned /rest/posts commentary - the legacy ugcPosts path does not use
 * little text and stays unescaped.
 */
function escapeLittleText(text: string): string {
  return text.replace(/[\\|{}@[\]()<>*_~]/g, (c) => `\\${c}`);
}

export interface LinkedInPostResult {
  success: boolean;
  linkedinPostId?: string;
  error?: string;
  requiresReauth?: boolean;
  /** LinkedIn's own HTTP status, when LinkedIn is what refused. */
  linkedinStatus?: number;
  /** LinkedIn's own message, trimmed. Undefined when the failure is ours. */
  linkedinMessage?: string;
  /**
   * Set when LinkedIn refused the post as a duplicate and named the share it
   * already has. That URN IS the post, so this is a recoverable refusal: the
   * content is live and our record of it is simply out of date.
   */
  duplicateOf?: string;
  /** Kruti refused before anything was sent to LinkedIn. For the publish limit; never sent to clients. */
  notSent?: true;
}

/**
 * Turn a LinkedIn error response into something worth showing a person.
 *
 * The status and body were always logged here and then thrown away, and the
 * caller was handed one sentence - "Failed to post to LinkedIn. Please try
 * again later." - for every cause there is. An expired token, a missing
 * w_member_social scope, LinkedIn's own rate limit, duplicate content and
 * LinkedIn being down all look identical from the outside, and they need
 * different fixes, so whoever is looking at the screen cannot act on any of
 * them.
 *
 * LinkedIn answers with JSON carrying a `message`, so that is preferred; the
 * raw body is the fallback. Capped at 300 characters because the body can be a
 * long trace, and collapsed to one line so it fits a toast.
 */
const DUPLICATE_MESSAGE = "This post is already on LinkedIn - LinkedIn refused it as a duplicate.";

function describeLinkedInError(status: number, errText: string): {
  error: string;
  linkedinStatus: number;
  linkedinMessage?: string;
} {
  let detail = (errText ?? "").trim();
  try {
    const parsed = JSON.parse(errText);
    detail = parsed?.message ?? parsed?.error_description ?? parsed?.error ?? detail;
  } catch {
    /* not JSON - keep the raw text */
  }
  if (typeof detail !== "string") detail = String(detail);
  detail = detail.replace(/\s+/g, " ").trim().slice(0, 300);

  // A prefix plus LinkedIn's own words tells the reader WHAT happened but
  // never what to do about it, and the four causes below each need something
  // different: a withdrawn permission needs signing in again, a duplicate
  // needs the text changed, rate limiting needs waiting, and LinkedIn being
  // down needs nothing at all. detail is still carried in linkedinMessage for
  // whoever reads the logs.
  const message =
    status === 403
      ? "LinkedIn refused the post. The posting permission is missing or was withdrawn - sign out and sign in again to grant it."
      : isDuplicateRefusal(status, errText)
        ? DUPLICATE_MESSAGE
        : status === 429
          ? "LinkedIn is rate limiting this account. Wait a while before trying again."
          : status >= 500
            ? "LinkedIn is having trouble right now. Try again in a few minutes."
            // Anything else: carry the status and LinkedIn's own words, because an
            // unrecognised failure is exactly the one worth seeing verbatim.
            : `LinkedIn refused the post (HTTP ${status})${detail ? `: ${detail}` : "."}`;

  return {
    error: message,
    linkedinStatus: status,
    linkedinMessage: detail || undefined,
  };
}

/**
 * LinkedIn answers a duplicate with the urn of the share it already has:
 * "Content is a duplicate of urn:li:share:7528730858439127040". Both the
 * legacy ugcPosts API and the versioned /rest/posts API do this. (The old
 * pattern here was `:d+` - a literal "d" - so it never matched a real urn.)
 */
function isDuplicateRefusal(status: number, errText: string): boolean {
  return status === 422 && /duplicate/i.test(errText ?? "");
}

function findDuplicateUrn(status: number, errText: string): string | undefined {
  if (status !== 422) return undefined;
  return errText.match(/urn:li:(?:share|ugcPost):\d+/)?.[0];
}

/** LinkedIn refused to start a media upload. Carries its answer, so the real cause is reported. */
class MediaUploadError extends Error {
  constructor(readonly status: number, readonly body: string) {
    super(`LinkedIn refused the media upload (HTTP ${status})`);
  }
}

/**
 * The result when a post's image, carousel or PDF could not be attached.
 *
 * Nothing is posted in that case. It used to go out anyway - as bare text, or
 * with only the first slide - and was recorded as a success, so the user found
 * out from LinkedIn. An upload creates no post, so trying again is safe.
 *
 * A revoked token, a withdrawn permission, rate limiting or an outage keeps its
 * own message: those need something else from the user than a new file.
 */
function mediaFailure(err: unknown, message: string): LinkedInPostResult {
  if (err instanceof MediaUploadError) {
    if (err.status === 401) {
      return {
        success: false,
        error: "LinkedIn token was revoked. Please sign out and sign in again.",
        requiresReauth: true,
        linkedinStatus: 401,
      };
    }
    if (err.status === 403 || err.status === 429 || err.status >= 500) {
      return { success: false, ...describeLinkedInError(err.status, err.body) };
    }
  }
  return { success: false, error: message };
}

/** Shown when LinkedIn refuses a post because another of the user's posts already has that text. */
const SAME_AS_ANOTHER_MESSAGE =
  "LinkedIn refused this post because another of your posts already on LinkedIn has the same text. Change the wording, then publish again.";

/**
 * Publishes a post. A duplicate refusal (result.duplicateOf) normally means
 * this very post is already live - an earlier attempt was cut off after
 * LinkedIn created it - and the callers reconcile the post to that share.
 *
 * That is wrong when the share belongs to ANOTHER post of the user: a copy made
 * with Duplicate carries the same text, LinkedIn refuses it, and the copy was
 * then marked Published and linked to the original's share, with no error
 * anywhere. Such a refusal is reported as a failure the user can fix.
 */
export async function postToLinkedIn(
  userId: string,
  post: Parameters<typeof publishToLinkedIn>[1]
): Promise<LinkedInPostResult> {
  const result = await publishToLinkedIn(userId, post);
  if (!result.duplicateOf) return result;
  const other = await prisma.post.findFirst({
    where: { linkedinPostId: result.duplicateOf, plan: { userId } },
    select: { id: true },
  });
  if (!other) return result;
  console.warn(`[publish] duplicate of ${result.duplicateOf}, which another post (${other.id}) already holds - reported as a failure`);
  return { ...result, duplicateOf: undefined, error: SAME_AS_ANOTHER_MESSAGE };
}

async function publishToLinkedIn(
  userId: string,
  post: {
    title?: string | null;   // Hook / opening line - prepended with line breaks
    body: string;
    hashtags: string | null;
    imageUrl: string | null;
    carouselImages?: string[] | null; // multiple images → multi-image (carousel) post
    documentUrl?: string | null; // PDF → LinkedIn document (swipeable PDF carousel) post
    documentName?: string | null;
    customSignature?: string | null;
  }
): Promise<LinkedInPostResult> {
  // Get a valid (auto-refreshed if needed) LinkedIn access token
  const accessToken = await getValidAccessToken(userId);
  if (!accessToken) {
    return {
      success: false,
      error: "LinkedIn access token expired. Please sign out and sign in again to reconnect.",
      requiresReauth: true,
      notSent: true,
    };
  }

  // Get LinkedIn user ID - prefer user.linkedinId, fall back to account.providerAccountId
  const account = await prisma.account.findFirst({
    where: { userId, provider: "linkedin" },
  });
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { subscription: true },
  });
  const linkedinId = user?.linkedinId || account?.providerAccountId;
  if (!linkedinId) {
    return { success: false, error: "No LinkedIn ID found. Please sign out and sign in again.", notSent: true };
  }

  // Backfill linkedinId silently if it was missing
  if (!user?.linkedinId && account?.providerAccountId) {
    prisma.user.update({
      where: { id: userId },
      data: { linkedinId: account.providerAccountId },
    }).catch(() => null);
  }

  // Build full post text: hook → body → hashtags → signature → watermark
  // (lib/post-text.ts, the same assembly the editor counts).
  const hashtags = parseStoredHashtags(post.hashtags);
  // User's post signature (appended to every post, overridden by customSignature if present)
  let signature = user?.postSignature?.trim();
  if (post.customSignature !== undefined && post.customSignature !== null) {
    signature = post.customSignature.trim();
  }
  const fullText = assemblePostText({
    title: post.title,
    body: post.body,
    hashtags,
    signature,
    // Kruti.io watermark for Free plan and lifetime-free-domain users.
    // currentPeriodEnd goes along so a paid row whose period has ended is
    // judged as Free here, the way every other gate judges it.
    watermark: shouldShowWatermark({
      subscriptionStatus: user?.subscription?.status,
      currentPeriodEnd: user?.subscription?.currentPeriodEnd,
      email: user?.email,
      role: user?.role,
    }),
  });

  // Refused here, before any upload: LinkedIn would refuse it anyway, after
  // the image or PDF had been sent, with a message nobody could act on.
  if (fullText.length > LINKEDIN_TEXT_LIMIT) {
    return { success: false, error: overLimitMessage(fullText.length), notSent: true };
  }

  // Build UGC post payload (text only initially)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ugcPost: Record<string, any> = {
    author: `urn:li:person:${linkedinId}`,
    lifecycleState: "PUBLISHED",
    specificContent: {
      "com.linkedin.ugc.ShareContent": {
        shareCommentary: { text: fullText },
        shareMediaCategory: "NONE",
      },
    },
    visibility: {
      "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC",
    },
  };

  // Media precedence: user PDF > multi-image carousel (rendered as a PDF) > single image.
  const docUrl =
    post.documentUrl && post.documentUrl.startsWith("https://") ? post.documentUrl : null;
  const carousel = (post.carouselImages ?? []).filter((u) => !!u && u.startsWith("https://"));
  const singleImage =
    post.imageUrl && post.imageUrl.startsWith("https://") ? post.imageUrl : carousel[0] ?? null;

  if (docUrl) {
    // User-uploaded PDF document → versioned Documents + Posts APIs. The legacy
    // ugcPosts DOCUMENT recipe is not permitted for this app (the v2 assets
    // registerUpload returns 403 for feedshare-document).
    const failed = "The PDF could not be added, so nothing was posted to LinkedIn. Try again, or upload the PDF again.";
    let documentUrn: string | null;
    try {
      const pdf = await readStoredPdf(docUrl);
      if (!pdf) return { ...mediaFailure(null, failed), notSent: true };
      documentUrn = await uploadDocumentBufferToLinkedIn(accessToken, linkedinId, pdf);
    } catch (docErr) {
      console.error("Document upload to LinkedIn failed, nothing posted:", docErr);
      return mediaFailure(docErr, failed);
    }
    if (!documentUrn) return mediaFailure(null, failed);
    return createDocumentPost(accessToken, linkedinId, fullText, documentUrn, post.documentName || "Document");
  }

  const slides = (post.carouselImages ?? []).length;
  if (slides > 1) {
    // Multiple images → publish as a swipeable PDF carousel document via the
    // versioned Documents + Posts APIs (ugcPosts cannot reference document URNs).
    const failed = "The carousel could not be added, so nothing was posted to LinkedIn. Try again, or create the carousel again.";
    // Every slide or none: a deck with a slide missing is not what was approved.
    if (carousel.length !== slides) return { ...mediaFailure(null, failed), notSent: true };
    let documentUrn: string | null;
    try {
      const pdfBytes = await imagesToPdf(carousel);
      if (!pdfBytes) return { ...mediaFailure(null, failed), notSent: true };
      documentUrn = await uploadDocumentBufferToLinkedIn(accessToken, linkedinId, pdfBytes);
    } catch (carErr) {
      console.error("Carousel PDF build/upload failed, nothing posted:", carErr);
      return mediaFailure(carErr, failed);
    }
    if (!documentUrn) return mediaFailure(null, failed);
    return createDocumentPost(accessToken, linkedinId, fullText, documentUrn, cleanInline(post.title) || "Carousel");
  }

  if (singleImage) {
    // A single image is the only image format the legacy UGC API reliably renders.
    const failed = "The image could not be added, so nothing was posted to LinkedIn. Try again, or change the image.";
    let asset: string | null;
    try {
      asset = await uploadImageToLinkedIn(accessToken, linkedinId, singleImage);
    } catch (imgErr) {
      console.error("Image upload to LinkedIn failed, nothing posted:", imgErr);
      return mediaFailure(imgErr, failed);
    }
    if (!asset) return mediaFailure(null, failed);
    ugcPost.specificContent = {
      "com.linkedin.ugc.ShareContent": {
        shareCommentary: { text: fullText },
        shareMediaCategory: "IMAGE",
        media: [{ status: "READY", media: asset }],
      },
    };
  }

  // Post to LinkedIn UGC API
  const res = await fetch("https://api.linkedin.com/v2/ugcPosts", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "X-Restli-Protocol-Version": "2.0.0",
    },
    body: JSON.stringify(ugcPost),
  });

  if (!res.ok) {
    const errText = await res.text();
    console.error("LinkedIn UGC post error:", res.status, errText);

    // If 401, the token might have been revoked despite our refresh check
    if (res.status === 401) {
      return {
        success: false,
        error: "LinkedIn token was revoked. Please sign out and sign in again.",
        requiresReauth: true,
        linkedinStatus: 401,
      };
    }

    // LinkedIn answers a duplicate with the urn of the share it already has:
    // "Content is a duplicate of urn:li:share:7528730858439127040". That is
    // the post, live on the member's feed - we just never recorded it,
    // usually because an earlier attempt was cut off after LinkedIn had
    // created the share but before we wrote it down. Handing the urn back
    // lets the caller reconcile instead of leaving the user to retry
    // something that can never succeed - and it was those retries that got
    // the account blocked with a 429 "UGC action was blocked".
    const duplicateOf = findDuplicateUrn(res.status, errText);

    return { success: false, duplicateOf, ...describeLinkedInError(res.status, errText) };
  }

  const data = await res.json();
  return { success: true, linkedinPostId: data.id };
}

/**
 * Delete a member's own post from LinkedIn. Idempotent - a 204 (deleted) or 404
 * (already gone) both count as success, so it works whether Kruti removes a still-
 * live post or the user already deleted it manually on LinkedIn. Uses the legacy
 * ugcPosts DELETE (w_member_social), which accepts share and ugcPost URNs.
 */
export async function deleteLinkedInPost(
  userId: string,
  linkedinPostId: string
): Promise<LinkedInPostResult> {
  const accessToken = await getValidAccessToken(userId);
  if (!accessToken) {
    return {
      success: false,
      error: "LinkedIn access token expired. Please sign out and sign in again to reconnect.",
      requiresReauth: true,
    };
  }

  const res = await fetch(
    `https://api.linkedin.com/v2/ugcPosts/${encodeURIComponent(linkedinPostId)}`,
    {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "X-Restli-Protocol-Version": "2.0.0",
      },
    }
  );

  // 204 = deleted (also returned for an already-deleted post); 404 = already gone.
  if (res.status === 204 || res.status === 404) {
    return { success: true };
  }
  if (res.status === 401) {
    return {
      success: false,
      error: "LinkedIn token was revoked. Please sign out and sign in again.",
      requiresReauth: true,
    };
  }
  const errText = await res.text();
  console.error("LinkedIn delete post error:", res.status, errText);
  return { success: false, error: "Couldn't remove the post from LinkedIn. Please try again." };
}

async function uploadImageToLinkedIn(
  accessToken: string,
  linkedinId: string,
  imageUrl: string
): Promise<string | null> {
  // Step 1: Register upload with LinkedIn
  const registerRes = await fetch(
    "https://api.linkedin.com/v2/assets?action=registerUpload",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "X-Restli-Protocol-Version": "2.0.0",
      },
      body: JSON.stringify({
        registerUploadRequest: {
          recipes: ["urn:li:digitalmediaRecipe:feedshare-image"],
          owner: `urn:li:person:${linkedinId}`,
          serviceRelationships: [
            {
              relationshipType: "OWNER",
              identifier: "urn:li:userGeneratedContent",
            },
          ],
        },
      }),
    }
  );

  if (!registerRes.ok) {
    const body = await registerRes.text();
    console.error("LinkedIn image register failed:", registerRes.status, body);
    throw new MediaUploadError(registerRes.status, body);
  }

  const registerData = await registerRes.json();
  const uploadUrl =
    registerData.value?.uploadMechanism?.[
      "com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest"
    ]?.uploadUrl;
  const asset = registerData.value?.asset;

  if (!uploadUrl || !asset) {
    console.error("LinkedIn image register: missing uploadUrl or asset");
    return null;
  }

  // Step 2: Read the image from our storage and upload it to LinkedIn. Only
  // our own stored files are read (readLinkedFile): imageUrl is user-writable.
  let imageBuffer: Buffer;
  try {
    imageBuffer = await readLinkedFile(imageUrl, MAX_IMAGE_BYTES);
  } catch (err) {
    console.error("Could not read the post image from storage:", imageUrl, (err as Error).message);
    return null;
  }
  const contentType = imageContentType(imageBuffer);

  const uploadRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": contentType,
    },
    body: new Uint8Array(imageBuffer),
  });

  if (!uploadRes.ok) {
    console.error("LinkedIn image upload PUT failed:", await uploadRes.text());
    return null;
  }

  return asset; // e.g. "urn:li:digitalmediaAsset:C5422AQG..."
}

/**
 * Upload PDF bytes via the versioned Documents API and return the document URN
 * (urn:li:document:...). The legacy v2 assets feedshare-document recipe is NOT
 * permitted for this app (403), so documents must use the versioned API.
 */
async function uploadDocumentBufferToLinkedIn(
  accessToken: string,
  linkedinId: string,
  pdfBytes: ArrayBuffer | Uint8Array
): Promise<string | null> {
  // Step 1: Initialize a document upload (versioned REST API)
  const registerRes = await fetch(
    "https://api.linkedin.com/rest/documents?action=initializeUpload",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "X-Restli-Protocol-Version": "2.0.0",
        "LinkedIn-Version": LINKEDIN_VERSION,
      },
      body: JSON.stringify({
        initializeUploadRequest: { owner: `urn:li:person:${linkedinId}` },
      }),
    }
  );

  if (!registerRes.ok) {
    const body = await registerRes.text();
    console.error("LinkedIn document initializeUpload failed:", registerRes.status, body);
    throw new MediaUploadError(registerRes.status, body);
  }

  const registerData = await registerRes.json();
  const uploadUrl = registerData.value?.uploadUrl;
  const documentUrn = registerData.value?.document;
  if (!uploadUrl || !documentUrn) {
    console.error("LinkedIn document initializeUpload: missing uploadUrl or document urn");
    return null;
  }

  // Step 2: Upload the PDF binary to LinkedIn
  const uploadRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/pdf",
    },
    body: pdfBytes as BodyInit,
  });

  if (!uploadRes.ok) {
    console.error("LinkedIn document upload PUT failed:", await uploadRes.text());
    return null;
  }

  return documentUrn; // e.g. "urn:li:document:D4D10AQ..."
}

/**
 * Publish a post with a document attachment (LinkedIn renders a multi-page PDF as a
 * swipeable carousel) via the versioned Posts API. The legacy ugcPosts API cannot
 * reference urn:li:document assets, so document posts must go through /rest/posts.
 */
async function createDocumentPost(
  accessToken: string,
  linkedinId: string,
  commentary: string,
  documentUrn: string,
  title: string
): Promise<LinkedInPostResult> {
  let res: Response;
  try {
    res = await fetch("https://api.linkedin.com/rest/posts", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "X-Restli-Protocol-Version": "2.0.0",
        "LinkedIn-Version": LINKEDIN_VERSION,
      },
      body: JSON.stringify({
        author: `urn:li:person:${linkedinId}`,
        commentary: escapeLittleText(commentary),
        visibility: "PUBLIC",
        distribution: {
          feedDistribution: "MAIN_FEED",
          targetEntities: [],
          thirdPartyDistributionChannels: [],
        },
        content: { media: { title, id: documentUrn } },
        lifecycleState: "PUBLISHED",
        isReshareDisabledByAuthor: false,
      }),
    });
  } catch (err) {
    // No answer: LinkedIn may or may not have created the post.
    console.error("LinkedIn document post request failed:", err);
    return {
      success: false,
      error: "Couldn't reach LinkedIn to publish the post. Check LinkedIn before trying again - it may already be live.",
    };
  }

  if (!res.ok) {
    const errText = await res.text();
    console.error("LinkedIn document post error:", res.status, errText);
    if (res.status === 401) {
      return {
        success: false,
        error: "LinkedIn token was revoked. Please sign out and sign in again.",
        requiresReauth: true,
        linkedinStatus: 401,
      };
    }
    const duplicateOf = findDuplicateUrn(res.status, errText);
    return { success: false, duplicateOf, ...describeLinkedInError(res.status, errText) };
  }

  // 201 Created - the post URN arrives in the x-restli-id response header. If it is
  // somehow absent, report the id as undefined (never an empty string) so the post
  // is not later treated as having a valid, deletable URN.
  const postId = res.headers.get("x-restli-id");
  return { success: true, linkedinPostId: postId ?? undefined };
}

/** The post's PDF from our storage, or null when it cannot be read. */
async function readStoredPdf(documentUrl: string): Promise<Buffer | null> {
  try {
    // Only our own stored files: documentUrl is user-writable.
    return await readLinkedFile(documentUrl, MAX_DOCUMENT_BYTES);
  } catch (err) {
    console.error("Could not read the post PDF from storage:", documentUrl, (err as Error).message);
    return null;
  }
}
