// Client-side transcript RAG: chunk → BM25 index → top-K retrieval.
//
// Mirrors the extension's `lib/transcript.ts`, minus the fetch step
// (the website already has an `/api/transcript` route that serves the
// parsed caption array to the client). We only chunk + index here.
//
// Why chunking + BM25 matters:
//   On-device Gemini Nano has a ~6k-token context window. Dumping a
//   full 30-minute transcript into the system prompt silently truncates
//   to the first few minutes and the model answers from stale context.
//   Retrieving the top-K most relevant chunks per user question keeps us
//   under the window while providing real grounding.

"use client";

import MiniSearch from "minisearch";

export interface TranscriptSegment {
  text: string;
  /** Start offset in seconds (number or numeric string). */
  start: number | string;
  /** Duration in seconds (number or numeric string). */
  dur?: number | string;
  duration?: number | string;
}

export interface TranscriptChunk {
  /** Zero-based chunk index — also doubles as the MiniSearch doc id. */
  id: number;
  text: string;
  start: number;
  end: number;
}

const chunkCache = new Map<string, TranscriptChunk[]>();
const indexCache = new Map<string, MiniSearch<TranscriptChunk>>();

function toNum(v: unknown): number {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? "0"));
  return Number.isFinite(n) ? n : 0;
}

/**
 * Group segments into ~`targetChars`-sized chunks with ~`overlapChars`
 * of overlap, so a sentence straddling a chunk boundary still matches
 * BM25 on both sides. 1000 chars ≈ 250 tokens.
 */
export function chunkSegments(
  segments: TranscriptSegment[],
  targetChars = 1000,
  overlapChars = 200
): TranscriptChunk[] {
  if (!segments || segments.length === 0) return [];

  const chunks: TranscriptChunk[] = [];
  let buf: TranscriptSegment[] = [];
  let bufLen = 0;
  let chunkId = 0;

  const flush = () => {
    if (buf.length === 0) return;
    const first = buf[0];
    const last = buf[buf.length - 1];
    const lastStart = toNum(last.start);
    const lastDur = toNum(last.dur ?? last.duration);
    chunks.push({
      id: chunkId++,
      text: buf
        .map((s) => s.text)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim(),
      start: toNum(first.start),
      end: lastStart + lastDur,
    });
  };

  for (const seg of segments) {
    buf.push(seg);
    bufLen += (seg.text?.length ?? 0) + 1;
    if (bufLen >= targetChars) {
      flush();
      // Build overlap from the tail of the just-flushed chunk.
      const overlap: TranscriptSegment[] = [];
      let overlapLen = 0;
      for (let i = buf.length - 1; i >= 0 && overlapLen < overlapChars; i--) {
        overlap.unshift(buf[i]);
        overlapLen += (buf[i].text?.length ?? 0) + 1;
      }
      buf = overlap;
      bufLen = overlapLen;
    }
  }
  flush();
  return chunks;
}

/** Build a BM25 index over transcript chunks. */
function buildIndex(chunks: TranscriptChunk[]): MiniSearch<TranscriptChunk> {
  const index = new MiniSearch<TranscriptChunk>({
    fields: ["text"],
    storeFields: ["id", "text", "start", "end"],
    searchOptions: {
      boost: { text: 1 },
      prefix: true,
      fuzzy: 0.2,
      combineWith: "AND",
    },
  });
  index.addAll(chunks);
  return index;
}

/**
 * Ensure the given video's transcript is chunked + indexed (cached).
 * Pass the transcript the server already fetched for this page.
 */
export function prepareTranscriptIndex(
  videoId: string,
  segments: TranscriptSegment[]
): { chunks: TranscriptChunk[]; index: MiniSearch<TranscriptChunk> } {
  let chunks = chunkCache.get(videoId);
  if (!chunks) {
    chunks = chunkSegments(segments);
    chunkCache.set(videoId, chunks);
  }
  let index = indexCache.get(videoId);
  if (!index) {
    index = buildIndex(chunks);
    indexCache.set(videoId, index);
  }
  return { chunks, index };
}

/**
 * Retrieve top-K most relevant chunks. For "summarize this" style
 * questions with no keyword hits, falls back to a spread of
 * first/middle/last chunks so the model sees the shape of the video.
 */
export function retrieveRelevantChunks(
  index: MiniSearch<TranscriptChunk>,
  chunks: TranscriptChunk[],
  query: string,
  topK = 5
): TranscriptChunk[] {
  if (!query.trim() || chunks.length === 0) {
    return chunks.slice(0, Math.min(topK, chunks.length));
  }
  const hits = index
    .search(query, { fuzzy: 0.2, prefix: true })
    .slice(0, topK);
  if (hits.length === 0) {
    const first = chunks[0];
    const last = chunks[chunks.length - 1];
    const mid = chunks[Math.floor(chunks.length / 2)];
    return [first, mid, last].filter(
      (c, i, a): c is TranscriptChunk =>
        Boolean(c) && a.findIndex((x) => x && x.id === c.id) === i
    );
  }
  const byId = new Map(chunks.map((c) => [c.id, c]));
  return hits
    .map((h) => byId.get(h.id as number))
    .filter((c): c is TranscriptChunk => Boolean(c));
}

/** Format chunks for injection into the system prompt. */
export function formatChunksForPrompt(chunks: TranscriptChunk[]): string {
  if (chunks.length === 0) return "";
  return chunks
    .map((c) => {
      const start = formatSeconds(c.start);
      const end = formatSeconds(c.end);
      return `- [${start}–${end}] ${c.text}`;
    })
    .join("\n");
}

function formatSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${mm}:${String(ss).padStart(2, "0")}`;
}
