// YouTube transcript fetcher.
//
// We previously used `youtube-transcript-api`, which internally called
// https://tactiq-apps-prod.tactiq.io/transcript — an undocumented third-party
// endpoint that started returning `401 Unauthorized: Missing App Check token`
// in late 2026, taking the whole library down.
//
// We tried scraping YouTube's `api/timedtext` endpoint directly (the way most
// older libraries do), but YouTube now silently returns an empty body for
// anonymous browser-style requests, regardless of User-Agent, Referer, or the
// `fmt=...` format requested. The `/youtubei/v1/get_transcript` Innertube
// endpoint also currently returns `FAILED_PRECONDITION` without a Proof of
// Origin token, which is non-trivial to generate.
//
// `youtube-caption-extractor` is actively maintained and handles the current
// YouTube behavior correctly. Keeping a thin wrapper around it here so the
// rest of the codebase keeps a stable `{ text, start, duration }[]` shape and
// so swapping the underlying library stays a one-file change.
//
// If you deploy to Vercel / AWS Lambda / Cloudflare Workers and start seeing
// empty transcripts, YouTube is blocking the datacenter IP. Pass a custom
// `fetch` that routes through a residential proxy (see the `getSubtitles`
// call below).

import { getSubtitles } from "youtube-caption-extractor";

export type TranscriptSegment = {
  text: string;
  /** Start time in seconds (as a string, for backward compatibility with
   *  existing `parseFloat(segment.start)` call sites). */
  start: string;
  /** Duration in seconds (as a string). */
  duration: string;
  /** Alias for `duration`, kept so new code can use `dur` without surprises. */
  dur: string;
};

type TranscriptCacheEntry = {
  data: TranscriptSegment[];
  expiry: number;
};

const transcriptCache: Record<string, TranscriptCacheEntry> = {};
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

// Language fallback order. We try these in sequence until one returns
// non-empty results. Many videos only expose `en` (auto-generated) or a
// regional variant like `en-GB`, and some have no English track at all.
const LANG_FALLBACKS = ["en", "en-US", "en-GB", ""];

export class TranscriptUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TranscriptUnavailableError";
  }
}

async function fetchSegmentsForLang(
  videoID: string,
  lang: string,
): Promise<TranscriptSegment[]> {
  const raw = await getSubtitles({
    videoID,
    // `lang: ""` makes the library fall back to the video's default track.
    lang: lang || undefined,
    // Leave `fetch` undefined → uses global fetch. If you're on Vercel and
    // hitting empty responses, inject an undici ProxyAgent-backed fetch here.
  });

  return raw.map((s) => ({
    text: s.text,
    start: s.start,
    duration: s.dur,
    dur: s.dur,
  }));
}

export async function getYoutubeTranscript(
  videoId: string,
): Promise<TranscriptSegment[]> {
  const now = Date.now();
  const cached = transcriptCache[videoId];
  if (cached && cached.expiry > now) {
    console.log(`✅ Transcript cache hit for videoId=${videoId}`);
    return cached.data;
  }

  let lastError: unknown = null;
  for (const lang of LANG_FALLBACKS) {
    try {
      const segments = await fetchSegmentsForLang(videoId, lang);
      if (segments.length > 0) {
        transcriptCache[videoId] = {
          data: segments,
          expiry: now + CACHE_TTL_MS,
        };
        console.log(
          `📥 Fetched ${segments.length} transcript segments for videoId=${videoId} (lang=${lang || "auto"})`,
        );
        return segments;
      }
    } catch (error) {
      lastError = error;
      // Try the next language in the fallback list.
    }
  }

  if (lastError) {
    const msg =
      lastError instanceof Error ? lastError.message : String(lastError);
    throw new TranscriptUnavailableError(
      `Could not fetch transcript for videoId=${videoId}: ${msg}`,
    );
  }
  throw new TranscriptUnavailableError(
    `No captions available for videoId=${videoId}`,
  );
}
