// Backend-agnostic notes API.
//
// Set `NEXT_PUBLIC_DB_BACKEND` in `.env.local` to pick a backend:
//   NEXT_PUBLIC_DB_BACKEND=firebase   → read from Firestore (default)
//   NEXT_PUBLIC_DB_BACKEND=supabase   → read from Supabase
//
// Any other value (or unset) falls back to `firebase`.
export interface Note {
    id: string
    videoId: string
    timestamp: string
    timestampSeconds: number
    image: string
    description: string
    createdAt: string
}

export type DbBackend = "firebase" | "supabase"

export function getDbBackend(): DbBackend {
    const raw = (process.env.NEXT_PUBLIC_DB_BACKEND ?? "firebase").toLowerCase()
    return raw === "supabase" ? "supabase" : "firebase"
}

export async function getNotesByUserAndVideo(
    userEmail: string,
    videoId: string
): Promise<Note[] | null> {
    const backend = getDbBackend()
    if (backend === "supabase") {
        const { getNotesFromSupabase } = await import("./supabase/notes")
        return getNotesFromSupabase(userEmail, videoId)
    }
    const { getNotesFromFirestore } = await import("./firebase/notes")
    return getNotesFromFirestore(userEmail, videoId)
}
