"use client";

// Drop-in replacement for Civic's `<UserButton />`.
// Signed out → "Sign in" pill button that launches Google popup.
// Signed in  → avatar + name, click to open a small menu with "Sign out".
import { useState, type CSSProperties } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useUser } from "@/components/providers/firebase-auth-provider";
import { LogOut, Loader2 } from "lucide-react";

interface UserButtonProps {
  className?: string;
  style?: CSSProperties;
}

export function UserButton({ className, style }: UserButtonProps) {
  const { user, isLoading, signIn, signOut } = useUser();
  const [pending, setPending] = useState(false);

  // Loading state (hydration + initial auth check)
  if (isLoading) {
    return (
      <button
        disabled
        style={style}
        className={`inline-flex items-center justify-center gap-2 border border-gray-200 dark:border-gray-800 rounded-md px-3 text-sm opacity-60 ${className ?? ""}`}
      >
        <Loader2 className="h-4 w-4 animate-spin" />
      </button>
    );
  }

  // Signed out
  if (!user) {
    return (
      <button
        type="button"
        disabled={pending}
        onClick={async () => {
          try {
            setPending(true);
            await signIn();
          } finally {
            setPending(false);
          }
        }}
        style={style}
        className={`inline-flex items-center justify-center gap-2 border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-800 rounded-md px-3 text-sm ${className ?? ""}`}
      >
        <GoogleIcon className="h-4 w-4" />
        <span>Sign in</span>
      </button>
    );
  }

  // Signed in
  const initials = (user.name || user.email || "?")
    .split(/[\s@]/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]!.toUpperCase())
    .join("");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          style={style}
          className={`inline-flex items-center justify-center gap-2 border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-800 rounded-md px-2 text-sm ${className ?? ""}`}
          aria-label="Account menu"
        >
          {user.picture ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={user.picture}
              alt={user.name ?? user.email ?? "user"}
              className="h-6 w-6 rounded-full"
              referrerPolicy="no-referrer"
            />
          ) : (
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-emerald-600 text-white text-[10px] font-semibold">
              {initials}
            </span>
          )}
          <span className="hidden sm:inline max-w-[140px] truncate">
            {user.name || user.email}
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="truncate">{user.email}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={async () => {
            await signOut();
          }}
          className="cursor-pointer"
        >
          <LogOut className="h-4 w-4 mr-2" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <path
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.75h3.57c2.08-1.92 3.28-4.74 3.28-8.07z"
        fill="#4285F4"
      />
      <path
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.75c-.99.66-2.25 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        fill="#34A853"
      />
      <path
        d="M5.84 14.12c-.22-.66-.35-1.36-.35-2.12s.13-1.46.35-2.12V7.04H2.18C1.43 8.52 1 10.2 1 12s.43 3.48 1.18 4.96l3.66-2.84z"
        fill="#FBBC05"
      />
      <path
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.04l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z"
        fill="#EA4335"
      />
    </svg>
  );
}
