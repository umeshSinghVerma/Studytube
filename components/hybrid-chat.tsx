// Hybrid AI chat panel — website edition.
//
// Direct port of the extension's HybridChat: Firebase AI Logic hybrid
// inference (on-device Gemini Nano → Firebase AI Logic cloud), transcript
// RAG grounding, markdown rendering, per-video chat persistence, stop
// button, Claude-style auto-scroll-pause.
//
// Differences from the extension version:
//   - Persists per-video history to localStorage instead of
//     chrome.storage.local.
//   - Transcript comes in as a prop (fetched server-side by the learn
//     page) instead of being fetched here.
//   - Taller composer / wider bubbles — the website has room.

"use client";

import { useEffect, useRef, useState } from "react";
import {
  Send,
  Cpu,
  Cloud,
  Zap,
  Sparkles,
  Loader2,
  Download,
  Square,
  Trash2,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  hybridGenerateStream,
  getOnDeviceAvailability,
  chooseEffectiveMode,
  downloadOnDeviceModel,
  type InferenceMode,
  type InferenceSource,
  type OnDeviceAvailability,
} from "@/lib/firebase/ai";
import {
  prepareTranscriptIndex,
  retrieveRelevantChunks,
  formatChunksForPrompt,
  type TranscriptSegment,
  type TranscriptChunk,
} from "@/lib/transcript-rag";
import {
  pullChat,
  pushChat,
  deleteChat,
  type StoredChatMessage,
} from "@/lib/firebase/chat-sync";
import { useUser } from "@/components/providers/firebase-auth-provider";
import type MiniSearch from "minisearch";
import type { Screenshot } from "./video-section";

interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  source?: InferenceSource;
}

interface HybridChatProps {
  videoId: string;
  videoTitle?: string;
  /** Transcript the server already fetched for this page. */
  transcript: TranscriptSegment[] | null;
  /**
   * The user's captured notes for this video. Used to resolve `@noteN`
   * mentions in the chat composer into real context — when the user
   * types "summarize @note1 @note3", we inject the referenced notes'
   * timestamp + description text into the model's system prompt so it
   * can answer about those specific notes.
   */
  screenshots?: Screenshot[];
  /** Called with a seconds number when the user taps a [m:ss] citation. */
  onTimestampClick?: (seconds: number) => void;
}

const SYSTEM_PROMPT = (
  videoTitle: string | undefined,
  videoId: string,
  transcriptContext: string,
  notesContext: string
) => {
  const header = `You are a concise study assistant helping a student understand a YouTube video.
Current video: ${videoTitle || "(unknown title)"} (id: ${videoId}).

Answer in Markdown. Use short headings and bullet lists. Keep answers under
250 words unless the user explicitly asks for detail.`;

  // Notes block is prepended when the user @-mentions one or more of
  // their own captured notes in the prompt (e.g. "summarize @note1").
  // The model should use these as primary context and cite their
  // timestamps when quoting them.
  const notesBlock = notesContext
    ? `\n\nTHE USER REFERENCED THESE NOTES THEY CAPTURED WHILE WATCHING:
${notesContext}

When answering about a referenced note, cite its timestamp in square
brackets like [m:ss] so it becomes a clickable link that jumps the
video to that moment. Prefer the user's own note wording over your own
paraphrase when quoting them back to themselves.`
    : "";

  if (!transcriptContext) {
    return `${header}${notesBlock}

No transcript is available for this video yet. If the user asks about specific
content of the video beyond what's in their referenced notes, say the
transcript is loading / unavailable and answer from the notes if possible.`.trim();
  }

  return `${header}${notesBlock}

Ground EVERY factual claim in the referenced notes (if any) and the
transcript excerpts below. If neither source contains the answer, say so
explicitly — do not invent facts. When you reference a moment in the
video, cite the timestamp in square brackets like [2:35].

RELEVANT TRANSCRIPT EXCERPTS (ordered by relevance to the question):
${transcriptContext}`.trim();
};

/**
 * Parse `@note1`, `@note12`, etc. tokens out of the user's prompt and
 * resolve them against the current screenshots list. Returns:
 *   - `referenced`: unique, in-order list of the Screenshots mentioned
 *   - `notesContext`: a plain-text block to inject into the system
 *     prompt (empty string if nothing resolved)
 *
 * We intentionally DO NOT rewrite the user's visible text — showing
 * `@note1` in the chat bubble is what the user typed and matches how
 * modern assistants surface mentions. The hidden context goes to the
 * model only.
 */
function resolveNoteMentions(
  text: string,
  screenshots: Screenshot[] | undefined
): { referenced: Screenshot[]; notesContext: string } {
  if (!screenshots || screenshots.length === 0) {
    return { referenced: [], notesContext: "" };
  }
  const mentionRe = /@note(\d+)/gi;
  const seen = new Set<string>();
  const referenced: Screenshot[] = [];
  for (const match of text.matchAll(mentionRe)) {
    const idx = parseInt(match[1], 10) - 1;
    if (Number.isNaN(idx) || idx < 0 || idx >= screenshots.length) continue;
    const note = screenshots[idx];
    if (seen.has(note.id)) continue;
    seen.add(note.id);
    referenced.push(note);
  }
  if (referenced.length === 0) {
    return { referenced: [], notesContext: "" };
  }
  const notesContext = referenced
    .map((n) => {
      const number = screenshots.findIndex((s) => s.id === n.id) + 1;
      const desc = (n.description || "(no description)").trim();
      return `Note ${number} [${n.timestamp}]: ${desc}`;
    })
    .join("\n");
  return { referenced, notesContext };
}

const chatStorageKey = (videoId: string) => `studytube:hybridChat:${videoId}`;

function loadSavedMessages(videoId: string): ChatMessage[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(chatStorageKey(videoId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ChatMessage[]) : [];
  } catch {
    return [];
  }
}

function saveMessages(videoId: string, messages: ChatMessage[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      chatStorageKey(videoId),
      JSON.stringify(messages)
    );
  } catch {
    // Quota / privacy mode — not worth bothering the user about.
  }
}

export function HybridChat({
  videoId,
  videoTitle,
  transcript,
  screenshots,
  onTimestampClick,
}: HybridChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  // Signed-in user — needed to scope Firestore chat sync by email.
  // Falls back to localStorage-only when unauthenticated.
  const { user: signedInUser } = useUser();
  const signedInEmail = signedInUser?.email ?? "";
  // Default to hybrid (auto): prefer on-device Nano when the Chrome
  // Prompt API is available, otherwise fall through to the cloud
  // path (Firebase AI Logic → gemini-3.5-flash-lite). Free-tier,
  // no user API key or Blaze billing required.
  const [mode, setMode] = useState<InferenceMode>("prefer_on_device");
  const [onDeviceStatus, setOnDeviceStatus] =
    useState<OnDeviceAvailability | null>(null);
  const [sending, setSending] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const hydratedRef = useRef(false);
  // "Is the user near the bottom?" — governs auto-scroll during streaming.
  const stickToBottomRef = useRef(true);

  // Transcript index built client-side from the prop.
  const [transcriptIndex, setTranscriptIndex] = useState<{
    chunks: TranscriptChunk[];
    index: MiniSearch<TranscriptChunk>;
  } | null>(null);

  // Probe on-device availability on mount.
  useEffect(() => {
    getOnDeviceAvailability().then(setOnDeviceStatus);
  }, []);

  // Rebuild (or restore from cache) the transcript index when video or
  // transcript changes. The underlying caches inside transcript-rag keep
  // this cheap even when flipping between tabs.
  useEffect(() => {
    if (!transcript || transcript.length === 0 || !videoId) {
      setTranscriptIndex(null);
      return;
    }
    const built = prepareTranscriptIndex(videoId, transcript);
    setTranscriptIndex(built);
  }, [videoId, transcript]);

  // Load this video's saved chat when the active video changes.
  //
  // Two-tier hydrate:
  //   1. Synchronous read from localStorage — instant, so the UI
  //      never flashes empty for returning users on the same device.
  //   2. Async read from Firestore (if signed in) — authoritative,
  //      pulls history saved from other devices / sessions. If the
  //      cloud copy is longer than the local copy we adopt it.
  //
  // We intentionally don't try to merge — a single-user chat only
  // ever grows on one device at a time, so "longer wins" is the
  // right rule and avoids duplicate/interleaved message bugs.
  useEffect(() => {
    hydratedRef.current = false;
    if (!videoId) {
      setMessages([]);
      hydratedRef.current = true;
      return;
    }
    const local = loadSavedMessages(videoId);
    setMessages(local);
    hydratedRef.current = true;
    if (!signedInEmail) return;
    let cancelled = false;
    (async () => {
      const remote = await pullChat(signedInEmail, videoId);
      if (cancelled || !remote) return;
      if (remote.length > local.length) {
        console.info(
          "[HybridChat] Firestore has",
          remote.length,
          "messages vs local",
          local.length,
          "— adopting cloud copy",
        );
        setMessages(
          remote.map((m) => ({
            role: m.role,
            text: m.text,
            source: m.source,
          })),
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [videoId, signedInEmail]);

  // Persist on every change (guarded so we don't wipe saved state
  // with []). localStorage write is synchronous and cheap; Firestore
  // write is debounced below so a streaming reply doesn't trigger a
  // write on every chunk.
  useEffect(() => {
    if (!hydratedRef.current || !videoId) return;
    saveMessages(videoId, messages);
  }, [messages, videoId]);

  // Debounced Firestore sync — 1s after the last message update,
  // write the current conversation to `/chats/{sharedChatId}`. One
  // network call per idle period instead of one per streamed token.
  useEffect(() => {
    if (!hydratedRef.current || !videoId || !signedInEmail) return;
    if (messages.length === 0) return;
    const payload: StoredChatMessage[] = messages.map((m) => ({
      role: m.role,
      text: m.text,
      ...(m.source && m.source !== "unknown"
        ? { source: m.source as "on-device" | "cloud" }
        : {}),
    }));
    const handle = window.setTimeout(() => {
      pushChat(signedInEmail, videoId, payload);
    }, 1000);
    return () => window.clearTimeout(handle);
  }, [messages, videoId, signedInEmail]);

  // Abort any in-flight stream on unmount so we don't keep burning tokens.
  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  // Auto-scroll to bottom on new chunks when the user is already at the bottom.
  useEffect(() => {
    if (!stickToBottomRef.current || !scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages]);

  // Track whether the user has scrolled away from the bottom.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
      stickToBottomRef.current = atBottom;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  async function handleDownloadNano() {
    setDownloadError(null);
    setDownloadProgress(0);
    try {
      await downloadOnDeviceModel((fraction) => setDownloadProgress(fraction));
      const after = await getOnDeviceAvailability();
      setOnDeviceStatus(after);
    } catch (err) {
      console.error("[HybridChat] Nano download failed:", err);
      setDownloadError(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloadProgress(null);
    }
  }

  async function handleSend() {
    const trimmed = input.trim();
    if (!trimmed || sending || !videoId) return;

    const availability = onDeviceStatus ?? (await getOnDeviceAvailability());
    const effectiveMode = chooseEffectiveMode(mode, availability);
    if (effectiveMode !== mode) {
      console.info(
        "[HybridChat] user asked for", mode, "but device is",
        availability, "→ routing via", effectiveMode
      );
    }

    const nextMessages: ChatMessage[] = [
      ...messages,
      { role: "user", text: trimmed },
      { role: "assistant", text: "", source: optimisticSource(effectiveMode) },
    ];
    setMessages(nextMessages);
    setInput("");
    setSending(true);
    stickToBottomRef.current = true;

    const history = messages.map((m) => m.text);

    // Resolve @noteN mentions against the current notes list. Any
    // resolved notes get their timestamp + description injected into
    // the system prompt so the model answers from the user's own
    // captured context rather than guessing from the transcript.
    const { referenced, notesContext } = resolveNoteMentions(trimmed, screenshots);
    if (referenced.length > 0) {
      console.info(
        "[HybridChat] user referenced notes:",
        referenced.map((n) => `${n.timestamp}: ${n.description.slice(0, 60)}`)
      );
    }

    // Retrieve top-K chunks and format them for the system prompt.
    let transcriptContext = "";
    if (transcriptIndex) {
      const topChunks = retrieveRelevantChunks(
        transcriptIndex.index,
        transcriptIndex.chunks,
        trimmed,
        5
      );
      transcriptContext = formatChunksForPrompt(topChunks);
      console.info(
        "[HybridChat] retrieved", topChunks.length,
        "chunks for prompt:", topChunks.map((c) => c.id)
      );
    }

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      // All paths route through the Firebase AI Logic hybrid
      // dispatcher — on-device Gemini Nano via Chrome Prompt API when
      // available, else cloud Gemini (`gemini-3.8-flash`) via
      // Firebase AI Logic's `GoogleAIBackend`. Free-tier eligible on
      // the Spark plan — no Blaze billing required.
      const { source } = await hybridGenerateStream({
        prompt: trimmed,
        history,
        systemInstruction: SYSTEM_PROMPT(
          videoTitle,
          videoId,
          transcriptContext,
          notesContext,
        ),
        mode: effectiveMode,
        signal: controller.signal,
        onChunk: (chunkText) => {
          setMessages((prev) => {
            const copy = prev.slice();
            const last = copy[copy.length - 1];
            if (last && last.role === "assistant") {
              copy[copy.length - 1] = { ...last, text: last.text + chunkText };
            }
            return copy;
          });
        },
      });

      setMessages((prev) => {
        const copy = prev.slice();
        const last = copy[copy.length - 1];
        if (last && last.role === "assistant") {
          copy[copy.length - 1] = { ...last, source };
        }
        return copy;
      });
    } catch (err) {
      console.error("[HybridChat] stream failed:", err);
      setMessages((prev) => {
        const copy = prev.slice();
        const last = copy[copy.length - 1];
        if (last && last.role === "assistant") {
          copy[copy.length - 1] = {
            ...last,
            text:
              (last.text || "") +
              "\n\n⚠️ Error: " +
              (err instanceof Error ? err.message : String(err)),
          };
        }
        return copy;
      });
    } finally {
      setSending(false);
      if (abortRef.current === controller) abortRef.current = null;
    }
  }

  function handleStop() {
    abortRef.current?.abort();
    setSending(false);
  }

  function handleClear() {
    setMessages([]);
    if (typeof window !== "undefined" && videoId) {
      try {
        window.localStorage.removeItem(chatStorageKey(videoId));
      } catch {
        // ignore
      }
    }
    // Also wipe the Firestore copy — otherwise a page reload would
    // re-hydrate the "longer wins" cloud copy and the clear would
    // feel like it didn't take.
    if (signedInEmail && videoId) {
      deleteChat(signedInEmail, videoId);
    }
  }

  const isDownloading = downloadProgress !== null;
  const showDownloadUI =
    onDeviceStatus === "downloadable" ||
    onDeviceStatus === "downloading" ||
    isDownloading;

  return (
    <div className="flex flex-col h-full overflow-hidden p-4">
      {/* Header: on-device status + transcript status + mode selector */}
      <div className="flex-shrink-0 flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {onDeviceStatus === null && (
            <span className="inline-flex items-center gap-1">
              <Loader2 className="w-3 h-3 animate-spin" /> checking device…
            </span>
          )}
          {onDeviceStatus === "available" && (
            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
              <Zap className="w-3 h-3" /> Nano ready
            </span>
          )}
          {onDeviceStatus === "downloading" && !isDownloading && (
            <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400">
              <Loader2 className="w-3 h-3 animate-spin" /> Nano downloading…
            </span>
          )}
          {onDeviceStatus === "downloadable" && !isDownloading && (
            <span className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400">
              <Cloud className="w-3 h-3" /> Cloud (Nano pending)
            </span>
          )}
          {onDeviceStatus === "unavailable" && (
            <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
              <Cloud className="w-3 h-3" /> Cloud only
            </span>
          )}
          {transcriptIndex && (
            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
              · ✓ transcript {transcriptIndex.chunks.length} chunks
            </span>
          )}
          {!transcriptIndex && transcript === null && (
            <span className="inline-flex items-center gap-1 text-muted-foreground">
              · <Loader2 className="w-3 h-3 animate-spin" /> transcript…
            </span>
          )}
          {!transcriptIndex && transcript !== null && transcript.length === 0 && (
            <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
              · no transcript
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {messages.length > 0 && !sending && (
            <Button
              onClick={handleClear}
              size="sm"
              variant="ghost"
              className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
              title="Clear this video's chat"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          )}
          <Select value={mode} onValueChange={(v) => setMode(v as InferenceMode)}>
            <SelectTrigger className="h-7 text-xs w-[140px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="prefer_on_device">hybrid (auto)</SelectItem>
              <SelectItem value="only_on_device">on-device only</SelectItem>
              <SelectItem value="only_in_cloud">cloud only</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Nano download affordance */}
      {showDownloadUI && (
        <div className="flex-shrink-0 mb-3 p-3 rounded-md border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-950/30">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs text-emerald-800 dark:text-emerald-300">
              <Cpu className="w-3.5 h-3.5" />
              <span className="font-medium">Install Gemini Nano on-device</span>
            </div>
            {!isDownloading && (
              <Button
                onClick={handleDownloadNano}
                size="sm"
                className="h-7 px-2 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                <Download className="w-3 h-3 mr-1" /> Download
              </Button>
            )}
          </div>
          <p className="mt-1 text-xs text-emerald-700/80 dark:text-emerald-400/70">
            ~1.5 GB one-time download. After this, answers run free, offline,
            and private — no network round-trip.
          </p>
          {isDownloading && (
            <div className="mt-2">
              <div className="w-full h-1.5 rounded-full bg-emerald-100 dark:bg-emerald-950 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all"
                  style={{ width: `${Math.round((downloadProgress ?? 0) * 100)}%` }}
                />
              </div>
              <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400">
                Downloading… {Math.round((downloadProgress ?? 0) * 100)}%
              </p>
            </div>
          )}
          {downloadError && (
            <p className="mt-1 text-xs text-red-600 dark:text-red-400">
              ⚠️ {downloadError}
            </p>
          )}
        </div>
      )}

      {/* Messages */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto overflow-x-hidden pr-1 space-y-3"
      >
        {messages.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center text-center text-sm text-muted-foreground px-4">
            <Sparkles className="w-7 h-7 mb-2 text-emerald-500" />
            <p className="font-medium text-foreground mb-1">Ask about this video</p>
            <p className="max-w-sm">
              Short questions run on-device with Gemini Nano when your Chrome
              supports it. Longer prompts fall back to Firebase AI Logic in the
              cloud automatically — no API key required.
            </p>
          </div>
        )}
        {messages.map((msg, i) => (
          <MessageBubble key={i} message={msg} onTimestampClick={onTimestampClick} />
        ))}
      </div>

      {/* Composer */}
      <div className="flex-shrink-0 mt-3 flex items-end gap-2">
        <HighlightingComposer
          value={input}
          onChange={setInput}
          onSubmit={handleSend}
          disabled={sending}
          placeholder={
            videoId
              ? screenshots && screenshots.length > 0
                ? `Ask about this video… (reference a note with @note1, @note2…)`
                : "Ask about this video…"
              : "Ask anything…"
          }
          notesCount={screenshots?.length ?? 0}
        />
        {sending ? (
          <Button
            onClick={handleStop}
            size="icon"
            className="bg-foreground text-background hover:bg-foreground/85 shrink-0"
            title="Stop generating"
          >
            <Square className="w-3 h-3 fill-current" />
          </Button>
        ) : (
          <Button
            onClick={handleSend}
            disabled={!input.trim()}
            size="icon"
            className="bg-emerald-600 hover:bg-emerald-700 text-white shrink-0"
            title="Send (Enter)"
          >
            <Send className="w-4 h-4" />
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * A textarea that visually highlights `@noteN` tokens in emerald as the
 * user types — the classic "overlay mirror" pattern:
 *
 *   1. An absolutely-positioned mirror <div> renders the same text the
 *      user has typed, but with `@noteN` substrings wrapped in a styled
 *      <span>. This div is the ONLY thing the user actually sees.
 *   2. The real <textarea> sits on top with `color: transparent`, so it
 *      contributes nothing visible — the caret and selection highlight
 *      still render (user-agent handles those separately from `color`),
 *      and the placeholder still shows because `::placeholder` has its
 *      own color channel.
 *   3. All keyboard/IME/selection/paste behavior comes from the real
 *      textarea — we didn't reinvent any of it.
 *
 * Why all the padding/font classes live on BOTH elements: the mirror's
 * text layout must match the textarea's EXACTLY (character-for-character
 * line wrapping). A 1px discrepancy causes visible ghosting where the
 * highlight pill slides off the real text. The scroll handler keeps the
 * mirror in sync when the textarea overflows past `max-h-32`.
 */
function HighlightingComposer({
  value,
  onChange,
  onSubmit,
  disabled,
  placeholder,
  notesCount,
}: {
  value: string;
  onChange: (next: string) => void;
  onSubmit: () => void;
  disabled: boolean;
  placeholder: string;
  notesCount: number;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);

  // Keep the mirror's scroll offset glued to the textarea's. The user
  // can type past `max-h-32` and the textarea will scroll internally;
  // without this, the highlight pills would stay pinned to the top
  // while the real text scrolled away underneath.
  useEffect(() => {
    const ta = textareaRef.current;
    const mirror = mirrorRef.current;
    if (!ta || !mirror) return;
    const sync = () => {
      mirror.scrollTop = ta.scrollTop;
      mirror.scrollLeft = ta.scrollLeft;
    };
    sync();
    ta.addEventListener("scroll", sync);
    return () => ta.removeEventListener("scroll", sync);
  }, []);

  // Also run a sync after the value changes (height may change too).
  useEffect(() => {
    const ta = textareaRef.current;
    const mirror = mirrorRef.current;
    if (!ta || !mirror) return;
    mirror.scrollTop = ta.scrollTop;
  }, [value]);

  // Shared classes that control geometry. BOTH elements must apply
  // this exact string or the mirror drifts out of alignment with the
  // underlying text.
  const sharedBoxClasses =
    "w-full rounded-md border border-input bg-background px-3 py-2 text-base md:text-sm leading-6 font-sans";

  return (
    <div className="relative flex-1">
      {/* The visible layer. It's underneath the real textarea but
          renders the only visible text. Non-interactive — pointer
          events pass through to the textarea above. */}
      <div
        ref={mirrorRef}
        aria-hidden="true"
        className={cn(
          sharedBoxClasses,
          "pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words text-foreground",
          // Transparent border so the inner content-box matches the
          // textarea's exactly (border is 1px on both sides).
          "border-transparent"
        )}
      >
        {renderComposerHighlighted(value)}
        {/* Zero-width space trailing character. If `value` ends with a
            "\n", browsers often collapse that trailing newline in a
            block layout — this keeps the mirror's height honest so it
            still matches the textarea's intrinsic height. */}
        {"\u200B"}
      </div>

      {/* The real input. Transparent text so only the mirror shows,
          but caret / selection / placeholder are still visible. */}
      <Textarea
        ref={textareaRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            onSubmit();
          }
        }}
        placeholder={placeholder}
        disabled={disabled}
        rows={1}
        className={cn(
          sharedBoxClasses,
          "resize-none min-h-[40px] max-h-32 relative bg-transparent",
          // caret-color keeps the blinking caret visible even though
          // the text itself is transparent. Selection backgrounds also
          // still render because the browser uses a separate layer.
          "text-transparent caret-foreground selection:bg-emerald-500/30",
          // Kill the default shadcn focus ring — it was double-stroking
          // on top of the mirror div's border and producing the glowy
          // halo the user asked us to remove. We still want the single
          // input border visible, so we keep `border-input` from
          // sharedBoxClasses; it just stops GLOWING on focus.
          "focus-visible:ring-0 focus-visible:ring-offset-0 focus-visible:outline-none"
        )}
      />

      {/* Subtle hint floating ABOVE the composer. Previously anchored
          to -bottom-5 but that pushed it out of the chat pane and got
          clipped by the surrounding container. Sitting just above the
          textarea keeps it in-flow visually while using the same
          absolute positioning (so it doesn't take up layout space and
          nudge the composer around). */}
      {notesCount > 0 && !value && (
        <div className="pointer-events-none absolute -top-5 left-1 text-[10px] text-muted-foreground/70 whitespace-nowrap">
          Tip: type <span className="text-emerald-600 font-medium">@note1</span>,{" "}
          <span className="text-emerald-600 font-medium">@note2</span>… to
          reference your captured notes.
        </div>
      )}
    </div>
  );
}

/**
 * Render the composer's current text with `@noteN` substrings replaced
 * by styled emerald pills. Returns plain ReactNode so it drops straight
 * into the mirror div.
 *
 * Preserves EVERY non-matched character verbatim (including spaces,
 * newlines, tabs) so the mirror's glyph positions line up 1:1 with the
 * real textarea underneath.
 */
function renderComposerHighlighted(text: string): React.ReactNode {
  if (!text) return null;
  const parts: React.ReactNode[] = [];
  const regex = /@note\d+/gi;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    parts.push(
      <span
        key={key++}
        // Inline span because text layout MUST stay in the same flow
        // as surrounding plain text (one wrong newline and the mirror
        // and textarea drift apart). `inline` (default) + background +
        // border-radius + semi-bold font-weight reads as a pill
        // without distorting character widths.
        className="rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 font-medium"
      >
        {match[0]}
      </span>
    );
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function optimisticSource(mode: InferenceMode): InferenceSource {
  if (mode === "only_on_device") return "on-device";
  if (mode === "only_in_cloud") return "cloud";
  return "on-device";
}

function MessageBubble({
  message,
  onTimestampClick,
}: {
  message: ChatMessage;
  onTimestampClick?: (seconds: number) => void;
}) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-lg bg-emerald-600 text-white px-3 py-2 text-sm whitespace-pre-wrap break-words">
          {renderWithNoteMentions(message.text)}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-start">
      <div className="max-w-[90%] rounded-lg bg-muted/60 border border-border/50 px-3 py-2 text-sm text-foreground">
        {message.text ? (
          <MarkdownContent text={message.text} onTimestampClick={onTimestampClick} />
        ) : (
          <span className="text-muted-foreground inline-flex items-center gap-2">
            <Loader2 className="w-3 h-3 animate-spin" /> Thinking…
          </span>
        )}
      </div>
      {message.source && message.text && <SourceBadge source={message.source} />}
    </div>
  );
}

/**
 * Convert a `m:ss` or `h:mm:ss` timestamp string into a total number of
 * seconds. Tolerates weird whitespace that sometimes shows up around a
 * dash in model output (e.g. `"0:00 "`).
 */
function timestampToSeconds(ts: string): number {
  const parts = ts
    .trim()
    .split(":")
    .map((p) => parseInt(p, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

/**
 * Matches an inline video timestamp citation. Handles:
 *
 *   - A single stamp:          [2:35]           or  [1:02:30]
 *   - A range (any dash):      [0:00-1:06]      [8:11–9:16]      [16:17—16:46]
 *   - With extra whitespace:   [0:00 – 1:06]
 *
 * Capture group 1 is the START stamp — that's what we seek to.
 */
const TIMESTAMP_CITATION_RE =
  /\[(\d{1,2}(?::\d{2}){1,2})(?:\s*[–—-]\s*\d{1,2}(?::\d{2}){1,2})?\]/g;

/**
 * Render the model's reply as real markdown. Detects inline timestamp
 * citations — single stamps like `[2:35]` AND ranges like `[8:11–9:16]`
 * — and makes them clickable, jumping the video player to the START of
 * the range. The visible text is preserved so the range stays readable.
 */
function MarkdownContent({
  text,
  onTimestampClick,
}: {
  text: string;
  onTimestampClick?: (seconds: number) => void;
}) {
  // Convert bare `[0:00–1:06]` / `[2:35]` tokens into
  // `[0:00–1:06](#t=NNN)` so ReactMarkdown turns them into links we can
  // intercept in the `a` renderer below. We preserve the original
  // bracket contents verbatim (including the dash style and the end
  // time) so a range still reads as a range to the student.
  const prepared = onTimestampClick
    ? text.replace(TIMESTAMP_CITATION_RE, (match, start: string) => {
        const seconds = timestampToSeconds(start);
        const inner = match.slice(1, -1); // strip the surrounding `[` and `]`
        return `[${inner}](#t=${seconds})`;
      })
    : text;

  return (
    <div className="chat-markdown text-sm leading-relaxed">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: (props) => <h1 className="text-base font-semibold mt-2 mb-1" {...props} />,
          h2: (props) => <h2 className="text-sm font-semibold mt-2 mb-1" {...props} />,
          h3: (props) => <h3 className="text-sm font-semibold mt-2 mb-1" {...props} />,
          h4: (props) => <h4 className="text-sm font-semibold mt-1.5 mb-0.5" {...props} />,
          p: (props) => <p className="mb-2 last:mb-0" {...props} />,
          ul: (props) => <ul className="list-disc pl-5 mb-2 space-y-1" {...props} />,
          ol: (props) => <ol className="list-decimal pl-5 mb-2 space-y-1" {...props} />,
          li: (props) => <li className="leading-relaxed" {...props} />,
          strong: (props) => <strong className="font-semibold" {...props} />,
          em: (props) => <em className="italic" {...props} />,
          a: ({ href, children, ...rest }) => {
            // Our injected timestamp links use the `#t=NNN` form.
            const m = href?.match(/^#t=(\d+)$/);
            if (m && onTimestampClick) {
              const seconds = parseInt(m[1], 10);
              return (
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onTimestampClick(seconds);
                  }}
                  className="inline-flex items-center px-1 py-0.5 rounded text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/30 transition-colors"
                >
                  {children}
                </button>
              );
            }
            // Non-timestamp links: external, new tab.
            return (
              <a
                className="text-emerald-700 dark:text-emerald-400 underline"
                target="_blank"
                rel="noreferrer noopener"
                href={href}
                {...rest}
              >
                {children}
              </a>
            );
          },
          code: ({ className, children, ...rest }) => {
            const isBlock = className?.includes("language-");
            if (isBlock) {
              return (
                <code
                  className="block p-2 my-2 rounded bg-muted/80 text-xs overflow-x-auto font-mono"
                  {...rest}
                >
                  {children}
                </code>
              );
            }
            return (
              <code
                className="px-1 py-0.5 rounded bg-muted/70 text-xs font-mono"
                {...rest}
              >
                {children}
              </code>
            );
          },
          pre: (props) => (
            <pre className="my-2 rounded bg-muted/80 overflow-x-auto" {...props} />
          ),
          blockquote: (props) => (
            <blockquote
              className="border-l-2 border-muted-foreground/40 pl-2 italic text-muted-foreground my-2"
              {...props}
            />
          ),
          hr: () => <hr className="my-2 border-border/60" />,
          table: (props) => (
            <table className="my-2 border-collapse text-xs" {...props} />
          ),
          th: (props) => (
            <th
              className="border border-border/60 px-2 py-0.5 font-semibold text-left"
              {...props}
            />
          ),
          td: (props) => (
            <td className="border border-border/60 px-2 py-0.5" {...props} />
          ),
        }}
      >
        {prepared}
      </ReactMarkdown>
    </div>
  );
}

/**
 * Split a user message on `@noteN` tokens and wrap each one in a
 * lightweight inline pill. Purely visual — the model already got the
 * resolved context via the system prompt — so this just gives the user
 * confirmation that the mention was syntactically recognized.
 *
 * We DON'T check whether the referenced index actually exists here;
 * even an out-of-range `@note99` gets the pill styling. That matches
 * what users expect from Discord/Slack: typing @someone always looks
 * like a mention, even before resolution. The context injection on the
 * send path is what gates actual grounding.
 */
function renderWithNoteMentions(text: string): React.ReactNode {
  const parts: React.ReactNode[] = [];
  const regex = /@note\d+/gi;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    parts.push(
      <span
        key={key++}
        className="inline-flex items-center px-1.5 py-0.5 rounded bg-white/25 text-white font-medium text-xs mx-0.5"
      >
        {match[0]}
      </span>
    );
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts.length > 0 ? parts : text;
}

function SourceBadge({ source }: { source: InferenceSource }) {
  if (source === "on-device") {
    return (
      <span className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 text-[10px] font-medium">
        <Cpu className="w-3 h-3" /> on-device · free · offline
      </span>
    );
  }
  if (source === "cloud") {
    return (
      <span className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-900/30 text-sky-700 dark:text-sky-400 text-[10px] font-medium">
        <Cloud className="w-3 h-3" /> cloud · gemini-3.5-flash-lite
      </span>
    );
  }
  return null;
}
