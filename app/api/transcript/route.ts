import {
  getYoutubeTranscript,
  TranscriptUnavailableError,
} from "@/lib/get-youtube-transcript";
import { NextResponse } from "next/server";

// Caption scraping must run in the Node.js runtime (not edge) and is per-video,
// so we don't want any ISR/caching magic between us and YouTube.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const { videoId } = await req.json();

    if (!videoId || typeof videoId !== "string") {
      return NextResponse.json(
        { error: "Video ID is required" },
        { status: 400 },
      );
    }

    const transcript = await getYoutubeTranscript(videoId);

    return NextResponse.json({
      success: true,
      transcript,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown transcript error";
    console.error("Error fetching transcript:", error);

    if (error instanceof TranscriptUnavailableError) {
      return NextResponse.json(
        { error: message, success: false },
        { status: 404 },
      );
    }

    return NextResponse.json(
      { error: `Failed to fetch transcript: ${message}`, success: false },
      { status: 500 },
    );
  }
}
