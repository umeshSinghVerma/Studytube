"use client"

// Settings modal — AI chat on StudyTube runs entirely on Firebase AI
// Logic (on-device Gemini Nano via Chrome's Prompt API when available,
// otherwise cloud Gemini via `GoogleAIBackend`). No per-provider API
// keys are needed, so there's nothing to configure here at the moment.
//
// This file used to expose an "API Keys" tab for OpenAI / Gemini /
// Groq keys read by `/api/gemini` — both the keys and that route are
// gone. Keeping the modal shell (and the gear icon that opens it) in
// place so preferences / account options can land here later without
// another UI shuffle.

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Cloud, Cpu } from "lucide-react"

interface SettingsModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function SettingsModal({ open, onOpenChange }: SettingsModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="rounded-md border border-border/60 bg-muted/40 p-4 space-y-3">
            <div className="flex items-start gap-2">
              <Cpu className="w-4 h-4 mt-0.5 text-emerald-600 flex-shrink-0" />
              <div className="text-sm">
                <div className="font-medium">On-device AI</div>
                <div className="text-muted-foreground text-xs">
                  Chrome&apos;s on-device Gemini Nano runs completely
                  offline when available — no account, no key, no cost.
                </div>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <Cloud className="w-4 h-4 mt-0.5 text-sky-600 flex-shrink-0" />
              <div className="text-sm">
                <div className="font-medium">Cloud AI</div>
                <div className="text-muted-foreground text-xs">
                  Falls back to Firebase AI Logic
                  (gemini-3.5-flash-lite) when on-device isn&apos;t
                  available. Authenticated via your Google sign-in +
                  Firebase App Check — no API key required.
                </div>
              </div>
            </div>
          </div>
          <p className="text-xs text-muted-foreground px-1">
            Additional preferences will appear here as the app grows.
          </p>
        </div>

        <div className="flex justify-end">
          <Button onClick={() => onOpenChange(false)}>Done</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
