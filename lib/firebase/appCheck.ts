// Firebase App Check initialization for the StudyTube website.
//
// Mirrors `Studytube-Extension/src/chrome-extension/firebase/appCheck.ts`:
// uses the same pinned debug token so no new registration is needed in the
// Firebase console. For hackathon submission + local-dev + demo recording
// this is the simplest path.
//
// When you move to production, swap `CustomProvider` for
// `ReCaptchaEnterpriseProvider` + a real site key — the rest of the code
// doesn't care which provider is behind `initializeAppCheck`.

"use client";

import {
  initializeAppCheck,
  CustomProvider,
  type AppCheck,
} from "firebase/app-check";
import { getFirebaseApp } from "./config";

// Same token the extension uses — one entry in Firebase console →
// App Check → Apps → Manage debug tokens covers both surfaces.
//
// Public-fork note: this token is specific to the hackathon Firebase
// project (study-kit-8184c). If you fork and point the website at
// your own Firebase project via NEXT_PUBLIC_FIREBASE_* env vars, you
// MUST also register your own debug token in the Firebase console
// and set `NEXT_PUBLIC_APPCHECK_DEBUG_TOKEN=<your-uuid>` in `.env.local`
// (or in Vercel's env vars). Otherwise App Check will reject every
// request because the baked-in token isn't registered under YOUR
// project → every Firebase call returns 403.
const DEBUG_TOKEN =
  process.env.NEXT_PUBLIC_APPCHECK_DEBUG_TOKEN ??
  "ddcbb502-81ee-454a-9c10-434df767f28e";

let appCheckInstance: AppCheck | null = null;

/**
 * Initialize App Check for this browser tab.
 * Safe to call repeatedly — only the first call actually registers.
 * MUST run before any Firebase AI Logic / Firestore / Auth call that is
 * subject to App Check enforcement.
 *
 * No-op on the server (Next.js SSR) — App Check is a browser concept.
 */
export function initializeWebAppCheck(): AppCheck | null {
  if (typeof window === "undefined") return null;
  if (appCheckInstance) return appCheckInstance;

  // Pin the debug token BEFORE `initializeAppCheck` runs. Using `self`
  // rather than `window` so the exact same code works if we ever reuse
  // this in a worker context.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (self as any).FIREBASE_APPCHECK_DEBUG_TOKEN = DEBUG_TOKEN;

  try {
    appCheckInstance = initializeAppCheck(getFirebaseApp(), {
      // CustomProvider's getToken is never invoked while debug mode is on,
      // but we still need to pass a provider. The placeholder rejects
      // loudly in case debug mode ever gets disabled by accident.
      provider: new CustomProvider({
        getToken: () =>
          Promise.reject(
            new Error(
              "[AppCheck] CustomProvider.getToken called — debug token mode " +
                "should prevent this. Did FIREBASE_APPCHECK_DEBUG_TOKEN get unset?"
            )
          ),
      }),
      isTokenAutoRefreshEnabled: true,
    });
    console.info(
      "[AppCheck] Website initialized with pinned debug token:",
      DEBUG_TOKEN
    );
  } catch (err) {
    console.error("[AppCheck] Failed to initialize:", err);
  }
  return appCheckInstance;
}
