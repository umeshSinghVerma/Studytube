// Auth gating now runs on the client via Firebase Auth state.
// We no longer need a Next.js middleware to block requests.
// Keeping the file as a no-op so Next's middleware pipeline stays happy
// and any future additions have an obvious home.
import { NextResponse, type NextRequest } from "next/server"

export default function middleware(_req: NextRequest) {
  return NextResponse.next()
}

export const config = {
  matcher: [],
}
