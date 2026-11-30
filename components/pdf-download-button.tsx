"use client";

// PDF download for the Learn page — mirrors the extension's PDF export so
// a student's notes PDF looks the same whether they exported from the
// Chrome extension (popup) or from the website.
//
// Design parity with the extension (src/chrome-extension/popup/components
// /pdf-generator.tsx):
//   - Emerald-green header banner with the video title in big type.
//   - One "card" per note: image on top, description underneath.
//   - Image is wrapped in a Link that deep-links back to YouTube at the
//     note's timestamp (so clicking a screenshot in the PDF opens the
//     video at that exact second).
//   - Page number bottom-left, "Created Using StudyTube" branding
//     bottom-right (same layout as the extension).
//
// Implementation notes:
//   - @react-pdf/renderer pulls in fontkit which expects Node globals
//     (Buffer, process). The website already has the matching
//     next.config polyfill chain set up for Firebase SDK; no extra Next
//     config change was required here when I installed the dep.
//   - We lazy-load @react-pdf/renderer via dynamic import on first
//     click. That keeps the ~500KB renderer bundle out of the initial
//     page load for users who never export.
//   - Everything renders as a Blob URL at click time (no React tree is
//     held mounted). This is lighter than @react-pdf/renderer's
//     <PDFDownloadLink> component and avoids an SSR mismatch.

import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";
import { useUser } from "@/components/providers/firebase-auth-provider";
import type { Screenshot } from "./video-section";

interface PDFDownloadButtonProps {
  screenshots: Screenshot[];
  videoId: string;
  /** Visible video title used for the PDF header + filename. */
  videoTitle?: string;
  /**
   * Playlist or channel label shown under the title on the cover
   * page (left half of the "Playlist: X · 14:37" subtitle). Matches
   * Android's drawCoverSubtitle.
   */
  channel?: string;
  /**
   * Formatted video duration ("14:37") shown as the right half of
   * the cover subtitle. Pushed to Firestore by the Android app.
   */
  duration?: string;
  className?: string;
  /** "sm" matches the other Notes-toolbar buttons; keep in sync. */
  size?: "sm" | "default";
  /** Button variant — "outline" matches the toolbar style. */
  variant?: "outline" | "default" | "ghost";
  /** Optional label override; defaults to "Download PDF". */
  label?: string;
}

export function PDFDownloadButton({
  screenshots,
  videoId,
  videoTitle,
  channel,
  duration,
  className,
  size = "sm",
  variant = "outline",
  label = "Download PDF",
}: PDFDownloadButtonProps) {
  const [generating, setGenerating] = useState(false);
  const { toast } = useToast();
  // Read the signed-in user so the PDF cover can personalize the
  // subtitle ("UMESH'S NOTES" vs the "STUDY NOTES" fallback).
  // `useUser()` returns null when the provider isn't mounted or the
  // user is signed out — either way we just skip the personalization.
  const { user } = useUser();
  const userFirstName = user?.name?.trim().split(/\s+/)[0];

  const safeTitle = (videoTitle || "Study Notes").trim();
  const dateStr = new Date().toISOString().split("T")[0];
  // Filename matches Android + extension: "StudyTube - <Title> - <date>.pdf"
  // Spaces + dash separators read as a sentence. Non-alphanum collapsed
  // to single spaces to keep the OS from refusing weird characters.
  const prettyTitle = safeTitle
    .replace(/[^A-Za-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80) || "Study Notes";
  const fileName = `StudyTube - ${prettyTitle} - ${dateStr}.pdf`;

  async function handleDownload() {
    if (!screenshots.length || generating) return;
    setGenerating(true);
    try {
      // Dynamic import — @react-pdf/renderer is heavy and uses fontkit,
      // which Next.js doesn't want to evaluate during SSR. Pulling it in
      // only at click time keeps the first-paint bundle small and side-
      // steps the SSR issue entirely.
      const [{ pdf }, mod] = await Promise.all([
        import("@react-pdf/renderer"),
        import("./pdf-document"),
      ]);
      const { StudyNotesDocument } = mod;

      // @react-pdf/renderer's <Image> only decodes PNG and JPEG. After
      // the extension's WebP compression switch, stored notes come back
      // as `data:image/webp;...` URLs — those would be silently dropped.
      // Transcode each one to JPEG in-browser before rendering the PDF.
      const normalized = await Promise.all(
        screenshots.map(async (s) => {
          const url = await toPdfSafeImage(s.imageUrl);
          return { ...s, imageUrl: url };
        })
      );

      // Fetch the brand logo once and convert to a data URL. We
      // reuse the same `toPdfSafeImage` helper so transcode logic
      // (PNG→JPEG etc.) applies uniformly. `toPdfSafeImage` only
      // accepts absolute URLs — the public asset lives at
      // `${origin}/logo.png`, so we build that explicitly rather
      // than relying on relative-URL resolution inside the
      // renderer worker. If the fetch fails (offline, missing
      // file) the PDF simply omits the logo instead of blowing
      // up — the cover's text still carries the brand identity.
      let logoDataUrl: string | undefined;
      try {
        const logoUrl = new URL("/logo.png", window.location.origin).toString();
        logoDataUrl = await toPdfSafeImage(logoUrl);
      } catch (err) {
        console.warn("[PDFDownloadButton] logo fetch failed, omitting", err);
      }

      const blob = await pdf(
        <StudyNotesDocument
          notes={normalized}
          videoId={videoId}
          title={safeTitle}
          userFirstName={userFirstName}
          logoDataUrl={logoDataUrl}
          channel={channel}
          duration={duration}
        />
      ).toBlob();

      // Trigger browser download by clicking a hidden anchor. This is
      // more reliable across browsers than window.open(blobURL) which
      // some will render inline instead of download.
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      // Give the browser a tick to start the download before we revoke.
      setTimeout(() => URL.revokeObjectURL(url), 1_000);

      toast({
        title: "PDF downloaded",
        description: `${screenshots.length} note${screenshots.length === 1 ? "" : "s"} exported.`,
      });
    } catch (err) {
      console.error("[PDFDownloadButton] generation failed:", err);
      toast({
        title: "PDF export failed",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setGenerating(false);
    }
  }

  const disabled = screenshots.length === 0 || generating;

  return (
    <Button
      size={size}
      variant={variant}
      onClick={handleDownload}
      disabled={disabled}
      className={className}
      title={
        screenshots.length === 0
          ? "Add some notes first"
          : `Download ${screenshots.length} note${screenshots.length === 1 ? "" : "s"} as PDF`
      }
    >
      {generating ? (
        <Loader2 className="w-4 h-4 mr-1 animate-spin" />
      ) : (
        <Download className="w-4 h-4 mr-1" />
      )}
      <span>{generating ? "Generating..." : label}</span>
    </Button>
  );
}

/**
 * Convert any browser-decodable image URL into a format @react-pdf's
 * <Image> can handle (PNG or JPEG data URL).
 *
 * Why this exists:
 *   The extension's compression pipeline now writes screenshots to
 *   Firestore as `data:image/webp;base64,...`. The browser decodes WebP
 *   natively — but @react-pdf/renderer does NOT. It only has decoders
 *   for PNG and JPEG, so any WebP (or AVIF, or SVG) silently fails and
 *   the image slot in the PDF comes up blank.
 *
 *   Trick: let the browser decode the WebP into an HTMLImageElement,
 *   paint it onto a hidden <canvas>, then export JPEG. The result is a
 *   plain `data:image/jpeg;base64,...` URL that @react-pdf is happy
 *   with. No external deps, no network, runs entirely in the main
 *   thread at click time.
 *
 * Returns the original URL unchanged if it's already PNG/JPEG, or if
 * decoding fails (which makes the PDF renderer fall back to "no image"
 * via the isRenderableImage filter — we don't want one bad note to
 * break the whole export).
 */
async function toPdfSafeImage(src: string | undefined | null): Promise<string | undefined> {
  if (!src) return undefined;

  // Fast-path: already a PNG or JPEG data URL — nothing to do.
  if (src.startsWith("data:image/png") || src.startsWith("data:image/jpeg")) {
    return src;
  }

  // Only attempt the transcode for things the browser can actually
  // decode via <img>. Relative paths / placeholders fall through and
  // get skipped by the document-side renderer guard.
  const decodable =
    src.startsWith("data:image/") ||
    src.startsWith("blob:") ||
    src.startsWith("http://") ||
    src.startsWith("https://");
  if (!decodable) return src;

  try {
    const img = await loadImage(src);
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth || 1280;
    canvas.height = img.naturalHeight || 720;
    const ctx = canvas.getContext("2d");
    if (!ctx) return src;
    // Flatten any alpha channel onto white so JPEG doesn't produce
    // weird black backgrounds for images that had transparency.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);
    // 0.85 quality — good visual fidelity, small enough that even a
    // hundred-note PDF stays under ~10MB.
    return canvas.toDataURL("image/jpeg", 0.85);
  } catch (err) {
    console.warn("[PDFDownloadButton] image transcode failed, skipping:", err);
    // Return something that isRenderableImage() will reject so the
    // document renders a text-only card instead of blowing up.
    return "";
  }
}

/**
 * Promise-wrap <img> loading so we can await it. Uses crossOrigin
 * "anonymous" for remote URLs so the canvas doesn't get tainted (which
 * would make toDataURL throw a SecurityError).
 */
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    // For data: / blob: URLs crossOrigin is a no-op; for http(s) URLs
    // it's required or the canvas becomes tainted on draw.
    if (src.startsWith("http://") || src.startsWith("https://")) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(new Error(`image load failed: ${String(e)}`));
    img.src = src;
  });
}
