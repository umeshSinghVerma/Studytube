// Supabase implementation of the notes read API.
// Isolated here so `lib/get-notes.ts` can pick between this and the
// Firestore implementation at runtime based on `NEXT_PUBLIC_DB_BACKEND`.
import { getSupabase } from "../supabase-config"
import type { Note } from "../get-notes"

export async function getNotesFromSupabase(
    userEmail: string,
    videoId: string
): Promise<Note[] | null> {
    const { data, error } = await getSupabase()
        .from("notes")
        .select("*")
        .eq("user_id", userEmail)
        .eq("videoId", videoId)
        .order("timestampSeconds", { ascending: true })

    if (error) {
        console.error("[supabase] Error fetching notes:", error.message)
        return null
    }

    return data as Note[]
}
