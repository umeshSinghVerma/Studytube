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

export const firebaseConfig = {
  apiKey:
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY ??
    "AIzaSyCM8TwhGbo154BMBN5Hs2Yx51-YiQ3w1qc",
  authDomain:
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ??
    "study-kit-8184c.firebaseapp.com",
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
