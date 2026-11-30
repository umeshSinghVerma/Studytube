// Browser-side Google Sign-in via Firebase Auth.
//
// Strategy depends on whether we're running on localhost or a deployed
// origin:
//
//   - LOCALHOST (`localhost` / `127.0.0.1`): try `signInWithPopup` first.
//     Popups give a nicer dev UX (no page reload), and Firebase special-
//     cases localhost so the cross-origin cookie dance between the main
//     window and the `firebaseapp.com` auth frame works.
//
//   - DEPLOYED (`*.vercel.app`, custom domains, anything else): skip
//     popup entirely and use `signInWithRedirect`. Chrome's third-party
//     cookie blocker (default since late 2024) treats the session
//     cookies set on `<project>.firebaseapp.com` as third-party relative
//     to the Vercel origin, so the popup "works" visually (Google shows
//     the account picker, user clicks their account) but the auth state
//     never gets handed back to the app → user looks like they signed
//     in, then the UI still shows the "Sign in" button.
//     See https://firebase.google.com/docs/auth/web/redirect-best-practices
//
// In both cases we ALSO fall back to redirect if popup raises
// `auth/popup-blocked` (adblocker / Safari / strict corporate Chrome).
//
// After a redirect, control returns to the app and the provider's
// `useEffect` calls `completeRedirectSignIn()` to pick up the result.
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  browserLocalPersistence,
  setPersistence,
  onAuthStateChanged,
  signOut as fbSignOut,
  type Auth,
  type User as FirebaseUser,
} from "firebase/auth";
import { getFirebaseApp } from "./config";

let _auth: Auth | null = null;
export function getFirebaseAuth(): Auth {
  if (_auth) return _auth;
  _auth = getAuth(getFirebaseApp());
  // Pin persistence to localStorage. This is the default — but being
  // explicit means we don't silently inherit `inMemory` persistence
  // in environments where IndexedDB is restricted (private-mode
  // Safari, some embedded webviews), which would otherwise cause
  // "signed in → reload page → signed out" bugs.
  setPersistence(_auth, browserLocalPersistence).catch((err) =>
    console.error("[auth] setPersistence failed:", err),
  );
  return _auth;
}

/**
 * Is this a "deployed" origin? True for anything that isn't localhost
 * or 127.0.0.1 — i.e. anywhere Chrome's third-party cookie blocker
 * will quietly break the popup flow against `firebaseapp.com`.
 */
function isDeployedOrigin(): boolean {
  if (typeof window === "undefined") return true; // SSR → be safe
  const host = window.location.hostname;
  return host !== "localhost" && host !== "127.0.0.1" && host !== "[::1]";
}

/**
 * Error codes that mean "popup didn't work — try a full-page redirect".
 * We deliberately do NOT fall back on `auth/popup-closed-by-user`
 * (user cancelled) or `auth/cancelled-popup-request` (second concurrent
 * click) — those are intentional cancellations, not blocked popups.
 */
const POPUP_UNAVAILABLE_CODES = new Set([
  "auth/popup-blocked",
  "auth/operation-not-supported-in-this-environment",
  "auth/web-storage-unsupported",
]);

export async function signInWithGoogle(): Promise<FirebaseUser | null> {
  const auth = getFirebaseAuth();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });

  // Deployed origins skip popup entirely — see file header for why.
  // signInWithRedirect never returns to this call; the promise
  // resolves after a full-page navigation to Google + back.
  if (isDeployedOrigin()) {
    console.info(
      "[auth] deployed origin → using signInWithRedirect (bypasses 3rd-party cookie block)",
    );
    await signInWithRedirect(auth, provider);
    return null;
  }

  // Localhost: try the nicer popup flow, redirect as a last resort.
  try {
    const result = await signInWithPopup(auth, provider);
    return result.user;
  } catch (err: unknown) {
    const code =
      err && typeof err === "object" && "code" in err
        ? String((err as { code: unknown }).code)
        : "";

    if (POPUP_UNAVAILABLE_CODES.has(code)) {
      console.info(
        "[auth] popup blocked (%s) — falling back to signInWithRedirect",
        code,
      );
      await signInWithRedirect(auth, provider);
      return null;
    }

    throw err;
  }
}

/**
 * Completes a redirect sign-in if the user just returned from Google.
 * Called once on app mount from <FirebaseAuthProvider>. Safe to call
 * when there's no pending redirect — just returns `null` cleanly.
 */
export async function completeRedirectSignIn(): Promise<FirebaseUser | null> {
  try {
    const result = await getRedirectResult(getFirebaseAuth());
    return result?.user ?? null;
  } catch (err) {
    console.error("[auth] getRedirectResult failed:", err);
    return null;
  }
}

export async function signOut(): Promise<void> {
  await fbSignOut(getFirebaseAuth());
}

export { onAuthStateChanged };
export type { FirebaseUser };
