// Horizontal notes strip.
//
// Lives in the empty space below the 16:9 video player in the left pane.
// Shows every note the user captured for THIS video as a horizontally
// scrollable row of thumbnails (screenshot + timestamp overlay). Clicking
// one jumps straight into the full Notes view with that note open.
//
// Keyboard: arrow keys scroll by one tile; Enter opens the focused tile
// (standard button semantics via native <button> + tabIndex).

"use client";

import { useRef } from "react";
import { ChevronLeft, ChevronRight, Camera } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Screenshot } from "./video-section";

interface NotesStripProps {
  screenshots: Screenshot[];
  /** Fires with the index of the clicked screenshot in `screenshots`. */
  onOpenNote: (index: number) => void;
  loading?: boolean;
}

export function NotesStrip({
  screenshots,
  onOpenNote,
  loading,
}: NotesStripProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  function scrollBy(direction: "left" | "right") {
    const el = scrollRef.current;
    if (!el) return;
    // One "page" ≈ 70% of the strip width, so the user sees some overlap
    // and doesn't lose their visual place.
    const delta = Math.round(el.clientWidth * 0.7) * (direction === "right" ? 1 : -1);
    el.scrollBy({ left: delta, behavior: "smooth" });
  }

  // Loading skeleton — same rhythm as the final strip so layout doesn't jump.
  if (loading) {
    return (
      <div className="h-full flex flex-col overflow-hidden rounded-md border border-border/50 bg-background/50">
        <StripHeader count={null} />
        <div className="flex-1 overflow-hidden px-3 py-2 flex gap-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="shrink-0 h-full aspect-video rounded-md bg-muted animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  // Empty state — don't blow away the space, hint at how to fill it.
  if (screenshots.length === 0) {
    return (
      <div className="h-full flex flex-col items-center justify-center rounded-md border border-dashed border-border/60 bg-background/30 text-center px-4 text-xs text-muted-foreground">
        <Camera className="w-4 h-4 mb-1.5 opacity-60" />
        <p className="font-medium text-foreground mb-0.5">No notes yet</p>
        <p>
          Capture screenshots from the StudyTube extension while watching —
          they&rsquo;ll show up here.
        </p>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col overflow-hidden rounded-md border border-border/50 bg-background/50">
      <StripHeader count={screenshots.length} />

      <div className="relative flex-1 overflow-hidden">
        {/* Scroll buttons — only visible on hover so they don't fight
            with the content. Pointer-events-none on the wrapper so the
            tiles still receive clicks through the overlay region. */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-between px-1 opacity-0 hover:opacity-100 transition-opacity">
          <Button
            onClick={() => scrollBy("left")}
            size="icon"
            variant="outline"
            className="pointer-events-auto h-7 w-7 rounded-full bg-background/90 backdrop-blur border-border/60 shadow-sm"
            title="Scroll left"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </Button>
          <Button
            onClick={() => scrollBy("right")}
            size="icon"
            variant="outline"
            className="pointer-events-auto h-7 w-7 rounded-full bg-background/90 backdrop-blur border-border/60 shadow-sm"
            title="Scroll right"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </Button>
        </div>

        <div
          ref={scrollRef}
          className="h-full overflow-x-auto overflow-y-hidden px-3 py-2 flex gap-2 scrollbar-thin"
          // Horizontal scroll via mouse wheel feels wrong by default; we
          // translate vertical wheel deltas to horizontal so track-pad
          // users can flick through the strip naturally.
          onWheel={(e) => {
            const el = scrollRef.current;
            if (!el) return;
            // Only hijack vertical scroll — horizontal track-pad swipes
            // already work and shouldn't be doubled.
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
              el.scrollLeft += e.deltaY;
              e.preventDefault();
            }
          }}
        >
          {screenshots.map((note, i) => (
            <button
              key={note.id}
              onClick={() => onOpenNote(i)}
              className="group shrink-0 h-full aspect-video relative rounded-md overflow-hidden border border-border/60 hover:border-emerald-500/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 transition-all hover:shadow-md"
              title={note.description || `Jump to ${note.timestamp}`}
            >
              {/* The thumbnail itself. Falls back to a solid muted tile
                  if the screenshot failed to load so the strip never has
                  a broken image icon. */}
              {note.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={note.imageUrl}
                  alt={note.description || `Note at ${note.timestamp}`}
                  className="w-full h-full object-cover"
                  loading="lazy"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = "none";
                  }}
                />
              ) : (
                <div className="w-full h-full bg-muted" />
              )}

              {/* Timestamp pill — bottom-left, always visible. */}
              <div className="absolute bottom-1 left-1 bg-black/75 text-white px-1.5 py-0.5 rounded text-[10px] font-medium leading-none">
                {note.timestamp}
              </div>

              {/* Description preview — slides up on hover. Stays
                  invisible otherwise so the strip stays scannable. */}
              {note.description && (
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/60 to-transparent px-2 pb-1.5 pt-6 translate-y-full group-hover:translate-y-0 transition-transform">
                  <p className="text-[10px] text-white line-clamp-2 leading-snug">
                    {note.description}
                  </p>
                </div>
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function StripHeader({ count }: { count: number | null }) {
  return (
    <div className="flex-shrink-0 flex items-center gap-2 px-3 py-1.5 border-b border-border/50 bg-muted/30">
      <Camera className="w-3 h-3 text-muted-foreground" />
      <span className="text-[11px] font-medium">Notes</span>
      {count !== null && (
        <span className="text-[10px] text-muted-foreground">
          {count} {count === 1 ? "note" : "notes"}
        </span>
      )}
      <div className="flex-1" />
      <span className="text-[10px] text-muted-foreground hidden sm:inline">
        Click a tile to open
      </span>
    </div>
  );
}
