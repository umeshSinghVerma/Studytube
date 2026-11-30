// Firestore implementation of the notes read API.
// Mirrors the Supabase schema 1:1: documents in `/notes/{id}` with a
// `user_id` field equal to the signed-in user's email.
import { collection, getDocs, query, where } from "firebase/firestore"
import { getDb } from "./firestore"
import type { Note } from "../get-notes"

export async function getNotesFromFirestore(
    userEmail: string,
    videoId: string
): Promise<Note[] | null> {
    try {
        const db = getDb()
        const q = query(
            collection(db, "notes"),
            where("user_id", "==", userEmail),
            where("videoId", "==", videoId),
        )
        const snap = await getDocs(q)
        const notes = snap.docs.map((d) => {
            const data = d.data() as Record<string, unknown>
            return {
                id: (data.id as string) ?? d.id,
                videoId: (data.videoId as string) ?? videoId,
                timestamp: (data.timestamp as string) ?? "",
                timestampSeconds: Number(data.timestampSeconds ?? 0),
                image: (data.image as string) ?? "",
                description: (data.description as string) ?? "",
                createdAt: (data.createdAt as string) ?? "",
            } satisfies Note
        })
        // Sort client-side so we don't need a composite index.
        notes.sort((a, b) => a.timestampSeconds - b.timestampSeconds)
        return notes
    } catch (error) {
        console.error("[firestore] Error fetching notes:", error)
        return null
    }
}
