// Browser-side Google Sign-in via Firebase Auth.
//
// Strategy: try `signInWithPopup` first (nicer UX — no page reload), and
// fall back to `signInWithRedirect` the moment the browser blocks the
// popup. This covers the two failure modes we see in the wild:
//
//   - Strict popup blockers (Safari, some Chrome setups, incognito mode,
//     ad-blocker extensions) → raises `auth/popup-blocked`.
//   - Mobile browsers that just silently never open popups → raises
//     `auth/popup-blocked` or `auth/operation-not-supported-in-this-environment`.
//
// After a redirect, control returns to the app and the provider's
// `useEffect` calls `getRedirectResult()` to complete the sign-in.
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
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
  return _auth;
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

  try {
    const result = await signInWithPopup(auth, provider);
    return result.user;
  } catch (err: unknown) {
    // Narrow to the Firebase error shape without pulling in the type —
    // the SDK's FirebaseError isn't exported from our import above.
    const code =
      err && typeof err === "object" && "code" in err
        ? String((err as { code: unknown }).code)
        : "";

    if (POPUP_UNAVAILABLE_CODES.has(code)) {
      // Fall back to full-page redirect. This function navigates away
      // and resolves AFTER the user comes back — we won't reach the
      // `return` below in this call. The provider's `getRedirectResult`
      // on next page load will complete the flow.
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
