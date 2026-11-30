// Website ↔ StudyTube Chrome Extension bridge.
//
// Problem: YouTube blocks requests from Vercel's datacenter IPs → the
// server-side `/api/transcript` route returns 404. The extension runs
// on the user's machine with a residential IP, so it CAN fetch the
// transcript. This module asks the extension (if installed) to fetch on
// our behalf, via a `window.postMessage` handshake with the extension's
// content script (see Studytube-Extension/src/chrome-extension/website-bridge.ts).
//
// Why postMessage and not chrome.runtime.sendMessage: we'd need to know
//10|// the exact published extension ID at build time, which makes dev/
// unpacked builds painful. postMessage is extension-ID-free — any
// StudyTube extension whose content script matches our origin can
// respond.

export interface TranscriptSegmentFromExtension {
  text: string;
  start: number;
  duration: number;
}

// The content script posts STUDYTUBE_EXTENSION_READY on page load. We
// remember the latest timestamp we saw it so `isExtensionAvailable()` is
// synchronous and instant.
let lastReadyAt = 0;
const READY_FRESHNESS_MS = 10_000;

if (typeof window !== "undefined") {
  window.addEventListener("message", (event: MessageEvent) => {
    if (event.source !== window) return;
    const data = event.data as { type?: string } | undefined;
    if (data?.type === "STUDYTUBE_EXTENSION_READY") {
      lastReadyAt = Date.now();
    }
  });
}

/**
 * Returns true if the StudyTube extension recently announced itself.
 * Synchronous — safe to call from anywhere.
 */
export function isExtensionAvailable(): boolean {
  return Date.now() - lastReadyAt < READY_FRESHNESS_MS;
}

/**
 * Ask the StudyTube extension to fetch a YouTube transcript. Resolves
 * with the segments, or rejects on timeout / extension error / extension
 * not installed.
 *
 * The extension's residential IP bypasses YouTube's datacenter IP block,
 * so this works where the server-side route fails.
 */
export function fetchTranscriptViaExtension(
  videoId: string,
  timeoutMs = 15_000
): Promise<TranscriptSegmentFromExtension[]> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined") {
      reject(new Error("extension bridge only works in the browser"));
      return;
    }

    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

    const timer = setTimeout(() => {
      window.removeEventListener("message", handler);
      reject(
        new Error(
          "StudyTube extension did not respond in time — is it installed and enabled?"
        )
      );
    }, timeoutMs);

    function handler(event: MessageEvent) {
      if (event.source !== window) return;
      const data = event.data as
        | {
            type?: string;
            requestId?: string;
            ok?: boolean;
            segments?: TranscriptSegmentFromExtension[];
            error?: string;
          }
        | undefined;
      if (!data || data.type !== "STUDYTUBE_TX_RESPONSE") return;
      if (data.requestId !== requestId) return;

      clearTimeout(timer);
      window.removeEventListener("message", handler);

      if (data.ok && Array.isArray(data.segments)) {
        resolve(data.segments);
      } else {
        reject(
          new Error(
            data.error || "Extension failed to fetch transcript (unknown error)"
          )
        );
      }
    }

    window.addEventListener("message", handler);
    window.postMessage(
      { type: "STUDYTUBE_TX_REQUEST", requestId, videoId },
      window.location.origin
    );
  });
}
