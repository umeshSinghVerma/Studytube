// Firebase client config for the StudyTube website.
// Shared with the Chrome extension — same project `study-kit-8184c`.
//
// NOTE on secrecy: the `apiKey` below is a PUBLIC identifier for
// Firebase Web SDKs, not a secret. It is safe to ship in a public
// GitHub repo and in the client bundle. Actual access control is
// enforced by App Check + Firebase Auth + Firestore security rules.
// See https://firebase.google.com/docs/projects/api-keys
//
// Every value is overridable at build time via `NEXT_PUBLIC_FIREBASE_*`
// env vars (copy `.env.example` → `.env.local` or set them in the
// Vercel dashboard). Overrides let forks point at their own Firebase
// project without editing source — the fallback is the author's
// hackathon project so a fresh `npm run build` on a clean clone Just
// Works for demos.
import { initializeApp, getApps, getApp, type FirebaseApp } from "firebase/app";

/**
 * Pick the right `authDomain` for the current environment.
 *
 * The problem this solves: Chrome, Safari, and Firefox now block
 * third-party cookies/storage by default. When `authDomain` is
 * `<project>.firebaseapp.com` and the app itself runs on a different
 * origin (e.g. `*.vercel.app`), the auth iframe's cookies get treated
 * as third-party and the sign-in state silently fails to persist —
 * exact symptom: user signs in via popup/redirect, returns to the
 * site, UI still shows "Sign in" button, clicking it just loops.
 *
 * Firebase's own fix (https://firebase.google.com/docs/auth/web/redirect-best-practices,
 * Option 3): host the auth handler on the SAME origin as the app, so
 * nothing is third-party. We accomplish that in two parts:
 *
 *   1. `vercel.json` rewrites `/__/auth/*` to `firebaseapp.com/__/auth/*`
 *      transparently, so GET /__/auth/handler on the Vercel domain
 *      actually serves Firebase's auth handler code.
 *   2. We set `authDomain` to the current window's host — so the
 *      Firebase SDK's iframes and redirects all stay same-origin.
 *
 * On localhost (dev), we keep `study-kit-8184c.firebaseapp.com` because
 * Firebase special-cases localhost and dev doesn't go through Vercel's
 * rewrite. Explicit env var override wins if set.
 */
const getAuthDomain = (): string => {
  const explicitOverride = process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN;
  if (explicitOverride) return explicitOverride;

  if (typeof window !== "undefined") {
    const host = window.location.host;
    const isLocalhost =
      host.startsWith("localhost") ||
      host.startsWith("127.0.0.1") ||
      host.startsWith("[::1]");
    if (!isLocalhost) return host;
  }

  // SSR / localhost fallback.
  return "study-kit-8184c.firebaseapp.com";
};

export const firebaseConfig = {
  apiKey:
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY ??
    "AIzaSyCM8TwhGbo154BMBN5Hs2Yx51-YiQ3w1qc",
  authDomain: getAuthDomain(),
  projectId:
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "study-kit-8184c",
  storageBucket:
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ??
    "study-kit-8184c.firebasestorage.app",
  messagingSenderId:
    process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? "322003246558",
  appId:
    process.env.NEXT_PUBLIC_FIREBASE_APP_ID ??
    "1:322003246558:web:2ef4b51f4b57a269e8d14f",
} as const;

export function getFirebaseApp(): FirebaseApp {
  return getApps().length ? getApp() : initializeApp(firebaseConfig);
}
