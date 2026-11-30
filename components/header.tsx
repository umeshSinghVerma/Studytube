"use client"

import { Button } from "@/components/ui/button"
import { Settings, Moon, Sun, Menu, X, FileText } from "lucide-react"
import { useTheme } from "next-themes"
import { SettingsModal } from "@/components/settings-modal"
import { useState } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { UserButton } from "@/components/auth/user-button"

interface HeaderProps {
  showSettings: boolean
  setShowSettings: (show: boolean) => void
}

export function Header({ showSettings, setShowSettings }: HeaderProps) {
  const { theme, setTheme } = useTheme()
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)


  return (
    <>
      <header className="sticky top-0 z-50 w-full border-b border-gray-200 dark:border-gray-800 bg-white/80 dark:bg-gray-950/80 backdrop-blur-md supports-[backdrop-filter]:bg-white/60 dark:supports-[backdrop-filter]:bg-gray-950/60">
        {/* Full-bleed bar: logo hugs the left viewport edge, actions hug
            the right. Previously we wrapped in `container mx-auto` which
            capped the header at ~1536px on wide screens — on a 1920px
            monitor that left 192px of unused gutter on each side and
            made the logo + buttons appear to float in the middle. */}
        <div className="flex h-14 items-center justify-between px-4 sm:px-6">
          {/* LEFT — brand */}
          <a
            href="/"
            className="flex items-center gap-2 shrink-0 group"
            aria-label="StudyTube home"
          >
            <motion.div
              whileHover={{ scale: 1.03 }}
              className="w-7 h-7 bg-gradient-to-br from-emerald-400 to-teal-500 rounded-md flex items-center justify-center shadow-sm"
            >
              <FileText className="w-3.5 h-3.5 text-white" />
            </motion.div>
            <span className="text-base font-semibold text-foreground tracking-tight whitespace-nowrap">
              StudyTube
            </span>
          </a>

          {/* RIGHT — theme, settings, user. All pinned to the viewport
              right edge; nothing lives in the middle so the header stays
              visually calm. */}
          <div className="flex items-center gap-1 sm:gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              className="h-9 w-9 p-0 hover:bg-gray-100 dark:hover:bg-gray-800"
              title={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            >
              <Sun className="h-4 w-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
              <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
              <span className="sr-only">Toggle theme</span>
            </Button>

            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowSettings(true)}
              className="h-9 w-9 p-0 hover:bg-gray-100 dark:hover:bg-gray-800"
              title="Settings"
            >
              <Settings className="h-4 w-4" />
              <span className="sr-only">Settings</span>
            </Button>

            {/* Subtle divider so the user chip visually separates from
                the generic action icons. Uses a 1px vertical line that
                matches the header border color. */}
            <span
              aria-hidden
              className="hidden sm:inline-block w-px h-5 bg-border/60 mx-1"
            />

            <UserButton
              style={{
                height: "36px",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
              className="hover:!text-black !text-black dark:!text-white font-semibold text-sm !rounded-md"
            />

            {/* Mobile overflow menu — visible only on < md. Still goes
                last so it stays at the extreme right edge. */}
            <Button
              variant="ghost"
              size="sm"
              className="md:hidden h-9 w-9 p-0 hover:bg-gray-100 dark:hover:bg-gray-800"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            >
              {isMobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              <span className="sr-only">Toggle menu</span>
            </Button>
          </div>
        </div>
      </header>

      <SettingsModal open={showSettings} onOpenChange={setShowSettings} />
    </>
  )
}
