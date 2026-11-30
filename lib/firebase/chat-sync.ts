// Firestore persistence for HybridChat conversation history.
//
// localStorage alone is fragile — clear browser data, switch devices,
// or use incognito, and the chat vanishes. This module mirrors each
// HybridChat conversation to a `/chats/{sharedChatId}` document so
// the user's study sessions survive beyond a single browser profile.
//
// Schema (one document per user+video):
//
//   /chats/{safeEmail}__{videoId}
//     {
//       user_id:    string   (email, required for security rules)
//       videoId:    string   (YouTube video ID)
//       messages:   Array<{ role, text, source? }>
//       updated_at: Timestamp
//     }
//
// The ID shape `${safeEmail}__${videoId}` matches the existing
// `/videos` and `/notes` collections, so a single chat only ever has
// one document regardless of which surface pushed it last.
//
// Firestore has a 1MB per-document limit. A typical study chat is a
// few KB; we truncate to the most recent 200 messages before writing
// just to guarantee we never hit that ceiling even for a marathon
// session. localStorage keeps the full untruncated copy.

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import { getDb } from "./firestore";

/**
 * Normalize an email into a Firestore-safe document ID. `/` is
 * illegal in doc IDs; `.` collides with path separators in some
 * contexts. Stay consistent with the Android app's `sharedDocId`
 * helper so cross-surface IDs match byte-for-byte.
 */
function safeEmail(email: string): string {
  return email.replace(/\//g, "_").replace(/\./g, "_");
}

export function sharedChatId(email: string, videoId: string): string {
  return `${safeEmail(email)}__${videoId}`.slice(0, 1500);
}

/**
 * Minimal message shape mirrored to Firestore. We intentionally do
 * NOT serialize per-message timestamps or IDs — the ordering in the
 * array is the ordering, and that's all HybridChat needs to rehydrate
 * the UI.
 */
export interface StoredChatMessage {
  role: "user" | "assistant";
  text: string;
  source?: "on-device" | "cloud" | "unknown";
}

interface ChatDoc {
  user_id: string;
  videoId: string;
  messages: StoredChatMessage[];
  updated_at: unknown; // serverTimestamp sentinel on write, Timestamp on read
}

/**
 * Pull the stored conversation for this (user, video). Returns null if
 * nothing has ever been synced, which tells the caller to fall back
 * to localStorage.
 */
export async function pullChat(
  email: string,
  videoId: string,
): Promise<StoredChatMessage[] | null> {
  if (!email || !videoId) return null;
  try {
    const db = getDb();
    const ref = doc(collection(db, "chats"), sharedChatId(email, videoId));
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const data = snap.data() as Partial<ChatDoc>;
    const messages = Array.isArray(data.messages) ? data.messages : [];
    // Defensive — strip anything that doesn't look like a real
    // message. A corrupted doc shouldn't crash the chat panel.
    return messages
      .filter(
        (m): m is StoredChatMessage =>
          !!m &&
          typeof m === "object" &&
          (m.role === "user" || m.role === "assistant") &&
          typeof m.text === "string",
      )
      .map((m) => ({
        role: m.role,
        text: m.text,
        ...(m.source ? { source: m.source } : {}),
      }));
  } catch (err) {
    // Don't bubble — chat should still work locally even if Firestore
    // is unreachable (e.g. App Check hiccup, offline).
    console.warn("[chat-sync] pull failed", err);
    return null;
  }
}

/**
 * Upsert the conversation. Debounced in HybridChat so we don't write
 * on every streaming chunk — this helper just does the write.
 *
 * Truncates to the most recent 200 messages before write to stay well
 * under Firestore's 1MB doc ceiling even for monster chats.
 */
export async function pushChat(
  email: string,
  videoId: string,
  messages: StoredChatMessage[],
): Promise<void> {
  if (!email || !videoId) return;
  if (!Array.isArray(messages)) return;
  try {
    const db = getDb();
    const ref = doc(collection(db, "chats"), sharedChatId(email, videoId));
    const truncated =
      messages.length > 200 ? messages.slice(messages.length - 200) : messages;
    const payload: ChatDoc = {
      user_id: email,
      videoId,
      // Sanitize — Firestore rejects undefined values inside arrays.
      messages: truncated.map((m) => ({
        role: m.role,
        text: m.text,
        ...(m.source ? { source: m.source } : {}),
      })),
      updated_at: serverTimestamp(),
    };
    await setDoc(ref, payload, { merge: true });
  } catch (err) {
    // Don't bubble — a failed sync shouldn't interrupt the user's
    // conversation. The next debounced flush (or page reload) will
    // retry naturally.
    console.warn("[chat-sync] push failed", err);
  }
}

/**
 * Wipe this (user, video) chat from Firestore — matches HybridChat's
 * trash-icon behavior, which also wipes localStorage for the same key.
 */
export async function deleteChat(
  email: string,
  videoId: string,
): Promise<void> {
  if (!email || !videoId) return;
  try {
    const db = getDb();
    const ref = doc(collection(db, "chats"), sharedChatId(email, videoId));
    await deleteDoc(ref);
  } catch (err) {
    console.warn("[chat-sync] delete failed", err);
  }
}
