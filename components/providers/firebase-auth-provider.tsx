"use client";

// Drop-in replacement for Civic's auth provider.
// Exposes `useUser()` with the SAME shape as `@civic/auth-web3/react` so that
// existing consumers (`useUser().user.email`, `const { user, signIn } = useUser()`)
// keep working without changes.
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  getFirebaseAuth,
  onAuthStateChanged,
  signInWithGoogle,
  completeRedirectSignIn,
  signOut as fbSignOut,
  type FirebaseUser,
} from "@/lib/firebase/auth";

/** The normalized user shape downstream code already destructures. */
export interface AppUser {
  uid: string;
  email: string | null;
  name: string | null;
  picture: string | null;
}

interface AuthContextValue {
  user: AppUser | null;
  isLoading: boolean;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
}

function toAppUser(u: FirebaseUser | null): AppUser | null {
  if (!u) return null;
  return {
    uid: u.uid,
    email: u.email,
    name: u.displayName,
    picture: u.photoURL,
  };
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function FirebaseAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const auth = getFirebaseAuth();

    // If the user just came back from a `signInWithRedirect` flow
    // (Firebase's fallback when the browser blocks popups), complete
    // the sign-in by consuming the redirect result. This fires ONCE
    // on mount — on subsequent renders it's a cheap no-op because
    // Firebase clears the pending-redirect state after the first call.
    completeRedirectSignIn().catch((err) => {
      console.error("[auth] completeRedirectSignIn error:", err);
    });

    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(toAppUser(u));
      setIsLoading(false);
    });
    return () => unsub();
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      signIn: async () => {
        try {
          await signInWithGoogle();
          // onAuthStateChanged will update `user`.
        } catch (err) {
          console.error("[auth] Google sign-in failed:", err);
          throw err;
        }
      },
      signOut: async () => {
        await fbSignOut();
      },
    }),
    [user, isLoading]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/**
 * Civic-compatible hook: returns `{ user, signIn, signOut, isLoading }`.
 * Both `useUser().user?.email` and `const { user } = useUser()` are supported.
 */
export function useUser(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error(
      "useUser() must be used inside <FirebaseAuthProvider> (check app/layout.tsx)."
    );
  }
  return ctx;
}
