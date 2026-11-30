"use client"

import { useState, useRef, useEffect } from "react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Card } from "@/components/ui/card"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { useToast } from "@/components/ui/use-toast"
import { cn } from "@/lib/utils"
import ReactMarkdown from "react-markdown"
import {
  MessageCircle,
  Brain,
  FileText,
  ImageIcon,
  Send,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Paperclip,
  Hash,
} from "lucide-react"
import type { Screenshot } from "./video-section"
// Hybrid AI panel (on-device Gemini Nano → Firebase AI Logic cloud).
// Replaces the old /api/gemini + user-API-key chat for the Chat tab,
// AND backs the Summary/Flashcards generators below.
import { HybridChat } from "./hybrid-chat"
import {
  hybridGenerate,
  hybridGenerateStream,
  type InferenceSource,
} from "@/lib/firebase/ai"

type AssistantMode = "chat" | "flashcards" | "summary"

interface Flashcard {
  id: string
  question: string
  answer: string
}

interface AIAssistantProps {
  /**
   * Kept for backwards-compat with the parent `Learn` page. The old
   * API-key dialog used it to open the Settings modal when the user
   * hadn't configured a provider key yet. The dialog is gone (all
   * AI calls now go through Firebase AI Logic — no user key), so
   * this prop is unused by the component itself.
   */
  setShowSettings: (show: boolean) => void
  screenshots: Screenshot[]
  videoId: string
  onTimestampClick?: (timeInSeconds: number) => void
  transcript: any[] | null
}

// Wrap a one-shot hybrid AI call with retry + exponential backoff.
// Firebase AI Logic cloud occasionally returns transient 5xx / timeout
// errors — one retry is almost always enough to recover. 3 attempts
// matches the chat tab's retry policy inside <HybridChat>.
async function hybridGenerateWithRetry(
  args: Parameters<typeof hybridGenerate>[0],
  maxAttempts = 3,
): Promise<{ text: string; source: InferenceSource }> {
  let lastErr: unknown = null
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await hybridGenerate(args)
    } catch (err) {
      lastErr = err
      if (attempt === maxAttempts) break
      const backoffMs = 500 * Math.pow(2, attempt - 1)
      await new Promise((r) => setTimeout(r, backoffMs))
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr))
}

// Same retry policy for the streaming variant. Note we only retry on
// errors BEFORE the first chunk arrives — once tokens have started
// streaming we don't restart (that would duplicate output).
async function hybridGenerateStreamWithRetry(
  args: Parameters<typeof hybridGenerateStream>[0],
  maxAttempts = 3,
): Promise<{ text: string; source: InferenceSource }> {
  let lastErr: unknown = null
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let sawChunk = false
    const wrappedOnChunk = args.onChunk
      ? (chunk: string, source: InferenceSource) => {
          sawChunk = true
          args.onChunk!(chunk, source)
        }
      : undefined
    try {
      return await hybridGenerateStream({ ...args, onChunk: wrappedOnChunk })
    } catch (err) {
      lastErr = err
      if (sawChunk) break // don't retry mid-stream
      if (attempt === maxAttempts) break
      const backoffMs = 500 * Math.pow(2, attempt - 1)
      await new Promise((r) => setTimeout(r, backoffMs))
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr))
}

const mockFlashcards: Flashcard[] = [
  {
    id: "1",
    question: "What is the useState hook used for in React?",
    answer: "useState is a React hook that allows you to add state to functional components. It returns an array with the current state value and a function to update it.",
  },
  {
    id: "2",
    question: "When does useEffect run by default?",
    answer: "useEffect runs after every render by default, including the first render and after every update.",
  },
  {
    id: "3",
    question: "How do you create a custom hook?",
    answer: 'A custom hook is a JavaScript function whose name starts with "use" and that may call other hooks. It allows you to extract component logic into reusable functions.',
  },
]

export function AIAssistant({ screenshots, videoId, onTimestampClick, transcript }: AIAssistantProps) {
  const { toast } = useToast()
  const [mode, setMode] = useState<AssistantMode>("chat")
  const [currentFlashcard, setCurrentFlashcard] = useState(0)
  const [showAnswer, setShowAnswer] = useState(false)
  // Timestamp clicks disable auto-scroll so the user's manual jump
  // isn't fought by the component scrolling back. Shared across the
  // Summary and Flashcards markdown renderers (chat mode uses its
  // own HybridChat, which handles scrolling internally).
  const [isUserScrolledUp, setIsUserScrolledUp] = useState(false)
  const [generatedSummary, setGeneratedSummary] = useState<string>("")
  const [summaryLoading, setSummaryLoading] = useState(false)
  const [generatedFlashcards, setGeneratedFlashcards] = useState<Flashcard[]>([])
  const [flashcardsLoading, setFlashcardsLoading] = useState(false)

  const summaryContainerRef = useRef<HTMLDivElement>(null)

  // Generate flashcards from transcript. Routes through Firebase AI
  // Logic (`gemini-3.5-flash-lite` cloud). No user API key needed —
  // App Check authenticates the request. Retries up to 3 times with
  // exponential backoff before surfacing an error.
  const generateFlashcards = async () => {
    if (!transcript || transcript.length === 0) {
      toast({
        title: "No Transcript Available",
        description: "Cannot generate flashcards without video transcript.",
        variant: "destructive",
      })
      return
    }

    setFlashcardsLoading(true)
    setGeneratedFlashcards([])
    setCurrentFlashcard(0)

    try {
      const transcriptText = transcript
        .map((seg: any) => `[${Math.floor(seg.start)}s] ${seg.text}`)
        .join(" ")

      const system = `You are an expert study-guide author. Produce 8–12 high-quality flashcards from the given video transcript.

Rules:
- Output ONLY a JSON array of objects. No prose, no markdown fences.
- Each object MUST have exactly these keys: "id" (string), "question" (string), "answer" (string).
- Questions should test understanding, not just recall.
- Answers should be 1–3 sentences, in markdown. Include at least one clickable timestamp link per card when possible, formatted as [MM:SS](?v=${videoId}&t=SECONDS).
- Prefer concepts that appear repeatedly or build on each other.`

      const prompt = `Generate flashcards from this transcript:\n\n${transcriptText}`

      const { text } = await hybridGenerateWithRetry({
        prompt,
        systemInstruction: system,
      })

      // Strip any accidental code-fence wrapping the model added.
      let clean = text.trim()
      if (clean.startsWith("```json")) clean = clean.replace(/^```json\s*/, "")
      else if (clean.startsWith("```")) clean = clean.replace(/^```\s*/, "")
      if (clean.endsWith("```")) clean = clean.replace(/\s*```$/, "")

      const parsed = JSON.parse(clean) as Flashcard[]
      if (!Array.isArray(parsed) || parsed.length === 0) {
        throw new Error("Model returned no flashcards")
      }
      setGeneratedFlashcards(parsed)
      toast({
        title: "Flashcards Generated",
        description: `${parsed.length} cards ready to review.`,
      })
    } catch (error) {
      console.error("Error generating flashcards:", error)
      toast({
        title: "Flashcards Error",
        description:
          error instanceof Error ? error.message : "Failed to generate flashcards.",
        variant: "destructive",
      })
    } finally {
      setFlashcardsLoading(false)
    }
  }

  // Generate the video summary. Routes through Firebase AI Logic
  // (`gemini-3.5-flash-lite` cloud). Streams tokens as they arrive so
  // the user sees partial output while the rest is still generating.
  // Retries up to 3 times with exponential backoff on pre-stream
  // errors.
  const generateSummary = async () => {
    if (!transcript || transcript.length === 0) {
      toast({
        title: "No Transcript Available",
        description: "Cannot generate summary without video transcript.",
        variant: "destructive",
      })
      return
    }

    setSummaryLoading(true)
    setGeneratedSummary("")

    try {
      const transcriptText = transcript
        .map((seg: any) => `[${Math.floor(seg.start)}s] ${seg.text}`)
        .join(" ")

      const system = `You are a careful study-notes writer. Summarize the given video transcript into clean, well-structured markdown.

Rules:
- Use H2 (##) section headings that match the structure of the video.
- Under each heading, 3–6 bullet points capturing the key ideas.
- End EVERY bullet point with a clickable timestamp link to the moment it discusses, formatted exactly as [MM:SS](?v=${videoId}&t=SECONDS). The SECONDS value must be the integer second from the transcript marker.
- Be faithful to the transcript. Don't invent facts, examples, or numbers.
- No preamble, no outro — start directly with the first H2.`

      const prompt = `Summarize this transcript:\n\n${transcriptText}`

      await hybridGenerateStreamWithRetry({
        prompt,
        systemInstruction: system,
        onChunk: (chunk) => {
          setGeneratedSummary((prev) => prev + chunk)
          // Auto-scroll to newest content unless the user has scrolled
          // up to re-read something earlier.
          if (!isUserScrolledUp && summaryContainerRef.current) {
            summaryContainerRef.current.scrollTop =
              summaryContainerRef.current.scrollHeight
          }
        },
      })
    } catch (error) {
      console.error("Error generating summary:", error)
      toast({
        title: "Summary Error",
        description:
          error instanceof Error ? error.message : "Failed to generate summary.",
        variant: "destructive",
      })
    } finally {
      setSummaryLoading(false)
    }
  }

  // Auto-generate summary when switching to summary mode and transcript is available
  useEffect(() => {
    if (mode === "summary" && transcript && transcript.length > 0 && !generatedSummary && !summaryLoading) {
      generateSummary()
    }
  }, [mode, transcript])

  // Auto-generate flashcards when switching to flashcards mode and transcript is available
  useEffect(() => {
    if (mode === "flashcards" && transcript && transcript.length > 0 && generatedFlashcards.length === 0 && !flashcardsLoading) {
      generateFlashcards()
    }
  }, [mode, transcript])

  // Reset summary and flashcards when video changes.
  useEffect(() => {
    setGeneratedSummary("")
    setGeneratedFlashcards([])
    setCurrentFlashcard(0)
  }, [videoId])

  // (chat mode scroll tracking + textarea autosizing used to live
  // here — that was all tied to the custom chat UI, which has been
  // replaced by <HybridChat>. HybridChat owns its own scroll/input
  // handling.)

  // (Dead code removed Nov 2026: `parseNoteReferences` and
  // `handleSendMessage` used to drive a custom chat UI that
  // POST'd to `/api/gemini` with the user's own API key. That
  // whole path is gone — chat mode now renders <HybridChat/>
  // which calls Firebase AI Logic directly. @note mentions moved
  // to HybridChat's `resolveNoteMentions`.)

  const nextFlashcard = () => {
    const flashcardsToUse = generatedFlashcards.length > 0 ? generatedFlashcards : mockFlashcards
    setCurrentFlashcard((prev) => (prev + 1) % flashcardsToUse.length)
    setShowAnswer(false)
  }

  const prevFlashcard = () => {
    const flashcardsToUse = generatedFlashcards.length > 0 ? generatedFlashcards : mockFlashcards
    setCurrentFlashcard((prev) => (prev - 1 + flashcardsToUse.length) % flashcardsToUse.length)
    setShowAnswer(false)
  }

  const handleTimestampClick = (timestamp: number) => {
    // Permanently prevent auto-scroll when timestamp is clicked
    setIsUserScrolledUp(true)
    
    if (onTimestampClick) {
      onTimestampClick(timestamp)
    }
  }

  // Convert seconds to MM:SS or HH:MM:SS format
  const formatTimestamp = (seconds: number): string => {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainingSeconds = Math.floor(seconds % 60);

    if (hours > 0) {
      return `${hours}:${minutes.toString().padStart(2, '0')}:${remainingSeconds.toString().padStart(2, '0')}`;
    } else {
      return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
    }
  }

  // Enhanced markdown renderer with clickable timestamps
  const renderMessageContent = (content: string) => {
    console.log('Rendering content length:', content.length);
    console.log('Content preview:', content.substring(0, 200));
    
    if (!content || content.trim() === '') {
      return <div>No content to display</div>;
    }

    // Clean up the content - remove markdown code block wrapper if present
    let cleanContent = content.trim();
    
    // Remove ```markdown at the beginning and ``` at the end
    if (cleanContent.startsWith('```markdown')) {
      cleanContent = cleanContent.replace(/^```markdown\s*/, '');
    } else if (cleanContent.startsWith('```')) {
      cleanContent = cleanContent.replace(/^```\s*/, '');
    }
    
    // Remove trailing ``` if present
    if (cleanContent.endsWith('```')) {
      cleanContent = cleanContent.replace(/\s*```$/, '');
    }
    
    console.log('Cleaned content preview:', cleanContent.substring(0, 200));

    // Defensively make bare bracketed timestamps clickable. The model
    // sometimes drops in `[2:35]`, `[0:00–1:06]`, `[8:11 — 9:16]`, or
    // `[1:02:30]` tokens in prose even though the prompt directs it to
    // emit proper `[SECONDS](?v=…&t=…)` links at the end of each point.
    // Convert those bare tokens into links that match the existing `a`
    // renderer below, preserving the original visible text so a range
    // still reads as a range to the student. We SEEK to the START of
    // the range. This runs BEFORE ReactMarkdown so proper markdown
    // links already in `[SECONDS](?v=...)` form are untouched (their
    // bracket content is numeric-only with no colon → regex skips them).
    const BARE_TIMESTAMP_RE =
      /\[(\d{1,2}(?::\d{2}){1,2})(?:\s*[–—-]\s*\d{1,2}(?::\d{2}){1,2})?\]/g;
    const toSeconds = (ts: string): number => {
      const parts = ts.trim().split(":").map((p) => parseInt(p, 10));
      if (parts.some((n) => Number.isNaN(n))) return 0;
      if (parts.length === 2) return parts[0] * 60 + parts[1];
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
      return 0;
    };
    cleanContent = cleanContent.replace(BARE_TIMESTAMP_RE, (match, start: string) => {
      const seconds = toSeconds(start);
      const inner = match.slice(1, -1); // strip the surrounding brackets
      return `[${inner}](?v=${videoId}&t=${seconds})`;
    });

    // Custom components for ReactMarkdown
    const components = {
      // Custom link renderer for timestamp links
      a: ({ href, children, ...props }: any) => {
        console.log('Link detected:', { href, children });
        
        // Check if this is a timestamp link - expects: [SECONDS](?v=videoId&t=SECONDS)
        // Now also handles decimal seconds like 569.16
        const timestampMatch = href?.match(/^\?v=([^&]+)&t=(\d+(\.\d+)?)$/);
        
        if (timestampMatch) {
          const videoId = timestampMatch[1];
          const seconds = Math.floor(parseFloat(timestampMatch[2])); // Convert to integer seconds
          const displayTime = formatTimestamp(seconds);

          // The link's visible text (`children`) can be one of two things:
          //   1. A pretty timestamp we injected from a bare bracket token
          //      (e.g. "0:00–1:06" or "8:11" — always contains a colon).
          //   2. The raw SECONDS number the prompt told the model to use
          //      (e.g. "569.16" — no colon). This looks ugly; we replace
          //      it with the formatted `displayTime`.
          const childText =
            typeof children === "string"
              ? children
              : Array.isArray(children)
              ? children.join("")
              : "";
          const prettyChildren = childText.includes(":") ? childText : displayTime;

          console.log('Timestamp link found:', { href, children, videoId, seconds, displayTime, prettyChildren });

          return (
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                console.log(`Timestamp button clicked: ${seconds}s (${displayTime})`);
                handleTimestampClick(seconds); // Use local handler to prevent auto-scroll
              }}
              className="inline-flex items-center px-1.5 py-0.5 mx-0.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 hover:scale-105 transform transition-all duration-150 cursor-pointer underline decoration-blue-400 hover:decoration-blue-600"
              title={`Jump to ${displayTime}`}
              type="button"
            >
              {prettyChildren}
            </button>
          );
        }
        
        console.log('Regular link detected:', { href, children });
        
        // Regular link - render as span to prevent navigation
        return (
          <span
            className="text-blue-600 dark:text-blue-400 cursor-default"
            {...props}
          >
            {children}
          </span>
        );
      },
      // Ensure other markdown elements render properly with better styling
      p: ({ children, ...props }: any) => <p className="mb-3 last:mb-0 text-gray-800 dark:text-gray-200 leading-relaxed" {...props}>{children}</p>,
      h1: ({ children, ...props }: any) => <h1 className="text-2xl font-bold mb-4 mt-6 first:mt-0 text-gray-900 dark:text-gray-100 border-b border-gray-200 dark:border-gray-700 pb-2" {...props}>{children}</h1>,
      h2: ({ children, ...props }: any) => <h2 className="text-xl font-semibold mb-3 mt-5 first:mt-0 text-gray-900 dark:text-gray-100" {...props}>{children}</h2>,
      h3: ({ children, ...props }: any) => <h3 className="text-lg font-semibold mb-2 mt-4 first:mt-0 text-gray-900 dark:text-gray-100" {...props}>{children}</h3>,
      h4: ({ children, ...props }: any) => <h4 className="text-base font-semibold mb-2 mt-3 first:mt-0 text-gray-900 dark:text-gray-100" {...props}>{children}</h4>,
      ul: ({ children, ...props }: any) => <ul className="list-disc pl-6 mb-3 space-y-1" {...props}>{children}</ul>,
      ol: ({ children, ...props }: any) => <ol className="list-decimal pl-6 mb-3 space-y-1" {...props}>{children}</ol>,
      li: ({ children, ...props }: any) => <li className="text-sm text-gray-700 dark:text-gray-300 leading-relaxed" {...props}>{children}</li>,
      code: ({ inline, children, ...props }: any) => 
        inline ? (
          <code className="bg-gray-100 dark:bg-gray-800 px-1.5 py-0.5 rounded text-sm font-mono text-pink-600 dark:text-pink-400" {...props}>{children}</code>
        ) : (
          <pre className="bg-gray-100 dark:bg-gray-800 p-3 rounded-lg text-sm font-mono overflow-x-auto mb-3" {...props}>
            <code>{children}</code>
          </pre>
        ),
      blockquote: ({ children, ...props }: any) => (
        <blockquote className="border-l-4 border-blue-500 pl-4 italic my-3 text-gray-600 dark:text-gray-400 bg-gray-50 dark:bg-gray-800/50 py-2 rounded-r" {...props}>{children}</blockquote>
      ),
      strong: ({ children, ...props }: any) => <strong className="font-semibold text-gray-900 dark:text-gray-100" {...props}>{children}</strong>,
      em: ({ children, ...props }: any) => <em className="italic text-gray-700 dark:text-gray-300" {...props}>{children}</em>,
    };
    
    console.log('About to render ReactMarkdown with components:', Object.keys(components));
    
    try {
      return (
        <div className="prose prose-sm dark:prose-invert max-w-none">
          <ReactMarkdown components={components}>
            {cleanContent}
          </ReactMarkdown>
        </div>
      );
    } catch (error) {
      console.error('ReactMarkdown error:', error);
      return (
        <div className="text-red-500">
          <p>Error rendering markdown content</p>
          <pre className="text-xs mt-2 bg-gray-100 p-2 rounded">{cleanContent}</pre>
        </div>
      );
    }
  }

  return (
    <div className="flex flex-col h-full bg-background">
      {/* Mode Selector */}
      <div className="p-4 border-b border-border">
        <div className="flex flex-wrap gap-2">
          <Button
            variant={mode === "chat" ? "default" : "outline"}
            size="sm"
            onClick={() => setMode("chat")}
            className="flex items-center space-x-1"
          >
            <MessageCircle className="w-4 h-4" />
            <span>Chat</span>
          </Button>
          <Button
            variant={mode === "flashcards" ? "default" : "outline"}
            size="sm"
            onClick={() => setMode("flashcards")}
            className="flex items-center space-x-1"
            disabled={flashcardsLoading}
          >
            {flashcardsLoading ? (
              <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
            ) : (
              <Brain className="w-4 h-4" />
            )}
            <span>Flashcards</span>
          </Button>
          <Button
            variant={mode === "summary" ? "default" : "outline"}
            size="sm"
            onClick={() => setMode("summary")}
            className="flex items-center space-x-1"
            disabled={summaryLoading}
          >
            {summaryLoading ? (
              <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
            ) : (
              <FileText className="w-4 h-4" />
            )}
            <span>Summary</span>
          </Button>
        </div>
      </div>

      {/* Content Area */}
      <div className="flex-1 overflow-hidden">
        {/*
          HybridChat is ALWAYS mounted (just hidden with CSS when
          another tab is active) instead of rendered conditionally.
          Why: conditional rendering unmounts the component on tab
          switch, which (a) tears down its React state so the input
          text / scroll position reset, and (b) triggers the
          abort-on-unmount cleanup that cancels any in-flight
          streaming reply mid-token. Flashcards and Summary dodge
          this because their state lives in this parent — chat's
          state lives inside HybridChat itself.

          Hidden-but-mounted means streaming replies keep arriving
          in the background while the user reads a flashcard, and
          switching back to Chat finds the conversation exactly as
          they left it.
        */}
        <div className={cn("h-full", mode === "chat" ? "" : "hidden")}>
          <HybridChat
            videoId={videoId}
            transcript={transcript}
            screenshots={screenshots}
            onTimestampClick={onTimestampClick}
          />
        </div>

        {mode === "flashcards" && (
          <div className="flex flex-col h-full">
            {transcript === null ? (
              <div className="h-full flex items-center justify-center text-center p-4">
                <div className="max-w-md">
                  <Brain className="w-12 h-12 mx-auto mb-4 text-muted-foreground opacity-50" />
                  <h3 className="text-lg font-medium mb-2">Loading Transcript</h3>
                  <p className="text-sm text-muted-foreground">
                    Please wait while we load the video transcript to generate flashcards.
                  </p>
                </div>
              </div>
            ) : transcript.length === 0 ? (
              <div className="h-full flex items-center justify-center text-center p-4">
                <div className="max-w-md">
                  <Brain className="w-12 h-12 mx-auto mb-4 text-muted-foreground opacity-50" />
                  <h3 className="text-lg font-medium mb-2">No Transcript Available</h3>
                  <p className="text-sm text-muted-foreground">
                    Cannot generate flashcards because the video transcript could not be loaded.
                  </p>
                </div>
              </div>
            ) : (
              <>
                {/* Flashcard Header */}
                <div className="p-4 border-b border-border">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-2">
                      <Brain className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                      <h2 className="text-lg font-semibold">Study Flashcards</h2>
                    </div>
                    {generatedFlashcards.length > 0 && !flashcardsLoading && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setGeneratedFlashcards([])
                          setCurrentFlashcard(0)
                          generateFlashcards()
                        }}
                      >
                        <RotateCcw className="w-4 h-4 mr-2" />
                        Regenerate
                      </Button>
                    )}
                  </div>
                </div>

                {/* Flashcard Content */}
                <div className="flex-1 flex flex-col p-4">
                  {flashcardsLoading ? (
                    <div className="h-full flex items-center justify-center text-center">
                      <div className="max-w-md">
                        <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-emerald-600 mx-auto mb-4"></div>
                        <h3 className="text-lg font-medium mb-2">Generating Flashcards</h3>
                        <p className="text-sm text-muted-foreground">
                          AI is analyzing the video transcript to create study flashcards...
                        </p>
                      </div>
                    </div>
                  ) : generatedFlashcards.length === 0 ? (
                    <div className="h-full flex items-center justify-center text-center">
                      <div className="max-w-md">
                        <Brain className="w-12 h-12 mx-auto mb-4 text-muted-foreground opacity-50" />
                        <h3 className="text-lg font-medium mb-2">Generate Flashcards</h3>
                        <p className="text-sm text-muted-foreground mb-4">
                          Create AI-powered study flashcards from this video with clickable timestamp references.
                        </p>
                        <Button onClick={generateFlashcards} disabled={!transcript || transcript.length === 0}>
                          <Brain className="w-4 h-4 mr-2" />
                          Generate Flashcards
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex-1 flex items-center justify-center">
                        <Card className="w-full max-w-2xl p-6">
                          <div className="text-center space-y-4">
                            <div className="flex items-center justify-between">
                              <span className="text-sm text-muted-foreground">
                                Card {currentFlashcard + 1} of {generatedFlashcards.length}
                              </span>
                              <span className="bg-emerald-100 dark:bg-emerald-900 text-emerald-700 dark:text-emerald-300 px-2 py-1 rounded text-xs font-medium">
                                AI Generated
                              </span>
                            </div>

                            <div className="min-h-[300px] flex items-center justify-center">
                              <div className="text-left w-full">
                                <h3 className="text-lg font-medium mb-4 text-center">{showAnswer ? "Answer:" : "Question:"}</h3>
                                <div className="text-foreground">
                                  {showAnswer ? (
                                    <div className="prose prose-sm dark:prose-invert max-w-none">
                                      {renderMessageContent(generatedFlashcards[currentFlashcard]?.answer || "")}
                                    </div>
                                  ) : (
                                    <p className="text-center text-lg">{generatedFlashcards[currentFlashcard]?.question}</p>
                                  )}
                                </div>
                              </div>
                            </div>

                            <Button onClick={() => setShowAnswer(!showAnswer)} variant="outline" className="w-full">
                              <RotateCcw className="w-4 h-4 mr-2" />
                              {showAnswer ? "Show Question" : "Show Answer"}
                            </Button>
                          </div>
                        </Card>
                      </div>

                      {/* Navigation Controls */}
                      <div className="flex justify-between items-center pt-4">
                        <Button onClick={prevFlashcard} variant="outline" disabled={generatedFlashcards.length <= 1}>
                          <ChevronLeft className="w-4 h-4 mr-1" />
                          Previous
                        </Button>
                        <div className="flex space-x-2">
                          <Button 
                            variant="ghost" 
                            size="sm"
                            onClick={() => {
                              setCurrentFlashcard(0)
                              setShowAnswer(false)
                            }}
                            className="text-xs"
                          >
                            First Card
                          </Button>
                          <Button 
                            variant="ghost" 
                            size="sm"
                            onClick={() => {
                              setCurrentFlashcard(generatedFlashcards.length - 1)
                              setShowAnswer(false)
                            }}
                            className="text-xs"
                          >
                            Last Card
                          </Button>
                        </div>
                        <Button onClick={nextFlashcard} variant="outline" disabled={generatedFlashcards.length <= 1}>
                          Next
                          <ChevronRight className="w-4 h-4 ml-1" />
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {mode === "summary" && (
          <div ref={summaryContainerRef} className="h-full overflow-y-auto p-4">
            {transcript === null ? (
              <div className="h-full flex items-center justify-center text-center">
                <div className="max-w-md">
                  <FileText className="w-12 h-12 mx-auto mb-4 text-muted-foreground opacity-50" />
                  <h3 className="text-lg font-medium mb-2">Loading Transcript</h3>
                  <p className="text-sm text-muted-foreground">
                    Please wait while we load the video transcript to generate a summary.
                  </p>
                </div>
              </div>
            ) : transcript.length === 0 ? (
              <div className="h-full flex items-center justify-center text-center">
                <div className="max-w-md">
                  <FileText className="w-12 h-12 mx-auto mb-4 text-muted-foreground opacity-50" />
                  <h3 className="text-lg font-medium mb-2">No Transcript Available</h3>
                  <p className="text-sm text-muted-foreground">
                    Cannot generate summary because the video transcript could not be loaded.
                  </p>
                </div>
              </div>
            ) : summaryLoading ? (
              <div>
                <div className="flex items-center justify-between mb-4 pb-2 border-b border-border">
                  <h2 className="text-lg font-semibold">Video Summary</h2>
                  <div className="flex items-center space-x-2">
                    <div className="animate-spin rounded-full h-4 w-4 border-t-2 border-b-2 border-emerald-600"></div>
                    <span className="text-sm text-muted-foreground">Generating...</span>
                  </div>
                </div>
                {generatedSummary ? (
                  <div className="animate-in fade-in duration-300">
                    <div className="prose prose-sm dark:prose-invert max-w-none">
                      {renderMessageContent(generatedSummary)}
                    </div>
                    <div className="mt-4 flex items-center space-x-2 text-muted-foreground border-t border-border pt-2">
                      <div className="flex space-x-1">
                        <div className="w-2 h-2 rounded-full bg-emerald-600 animate-pulse"></div>
                        <div className="w-2 h-2 rounded-full bg-emerald-600 animate-pulse delay-100"></div>
                        <div className="w-2 h-2 rounded-full bg-emerald-600 animate-pulse delay-200"></div>
                      </div>
                      <span className="text-xs">AI is writing summary...</span>
                    </div>
                  </div>
                ) : (
                  <div className="h-full flex items-center justify-center text-center">
                    <div className="max-w-md">
                      <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-emerald-600 mx-auto mb-4"></div>
                      <h3 className="text-lg font-medium mb-2">Generating Summary</h3>
                      <p className="text-sm text-muted-foreground">
                        AI is analyzing the video transcript to create a comprehensive summary...
                      </p>
                    </div>
                  </div>
                )}
              </div>
            ) : generatedSummary ? (
              <div className="animate-in fade-in duration-500">
                <div className="flex items-center justify-between mb-4 pb-2 border-b border-border">
                  <h2 className="text-lg font-semibold">Video Summary</h2>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setGeneratedSummary("")
                      generateSummary()
                    }}
                    disabled={summaryLoading}
                  >
                    <RotateCcw className="w-4 h-4 mr-2" />
                    Regenerate
                  </Button>
                </div>
                <div className="prose prose-sm dark:prose-invert max-w-none">
                  {renderMessageContent(generatedSummary)}
                </div>
              </div>
            ) : (
              <div className="h-full flex items-center justify-center text-center">
                <div className="max-w-md">
                  <FileText className="w-12 h-12 mx-auto mb-4 text-muted-foreground opacity-50" />
                  <h3 className="text-lg font-medium mb-2">Generate Summary</h3>
                  <p className="text-sm text-muted-foreground mb-4">
                    Create an AI-powered summary of this video with clickable timestamps.
                  </p>
                  <Button onClick={generateSummary} disabled={!transcript || transcript.length === 0}>
                    <FileText className="w-4 h-4 mr-2" />
                    Generate Summary
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* API Key Dialog removed — all AI calls now go through
          Firebase AI Logic, no user-provided provider keys needed. */}
    </div>
  )
}