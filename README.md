# 🎓 StudyTube — Smart YouTube Learning Companion

<div align="center">

**The web surface of the StudyTube hybrid-AI study suite.**
Built for the [`#BuildHybridAI 2026`](https://devpost.com/) hackathon.

[![Live Demo](https://img.shields.io/badge/Live_Demo-studytube--beta.vercel.app-black?style=for-the-badge&logo=vercel)](https://studytube-beta.vercel.app)
[![Next.js](https://img.shields.io/badge/Next.js-14.2-black?style=for-the-badge&logo=next.js)](https://nextjs.org)
[![Firebase](https://img.shields.io/badge/Firebase_AI_Logic-orange?style=for-the-badge&logo=firebase)](https://firebase.google.com/docs/ai-logic)
[![Chrome Nano](https://img.shields.io/badge/Gemini_Nano-on--device-4285F4?style=for-the-badge&logo=google-chrome)](https://developer.chrome.com/docs/ai/prompt-api)

<table>
  <tr>
    <td><img src="https://github.com/user-attachments/assets/f26fd3ea-c076-4d4c-bb5c-ecc8919a110b" width="100%"/></td>
  </tr>
</table>

<em>Revolutionizing the way students learn from YouTube</em>

</div>

---

## 🌟 Inspiration

Exams are a month away and you're watching countless educational videos on
YouTube, feeling productive and prepared. But then exam week arrives, and the
real challenge begins — **revision**.

Your options?

1️⃣ Pause every few seconds to jot down notes — tedious and time-consuming
2️⃣ Screenshot key moments, paste them into a Word doc, and scramble to add
   context — frustrating, right?
3️⃣ Spend hours organizing everything instead of actually revising

And then, just when you need clarity the most, a doubt pops up about a concept.
**You wish you could directly ask the tutor in the video, "Can you explain
that part again?"**

What if you could watch videos, snapshot important moments, instantly get a
clean organized PDF (with timestamps!), and **ask the AI anything about the
video — with answers grounded in the actual captured notes**?

That's exactly why we built **StudyTube**.

---

## 🧩 Three surfaces, one brain

StudyTube lives wherever you learn. All three surfaces share the same
Firebase backend (project `study-kit-8184c`) — sign in once, your notes
follow you across devices.

| Surface | What it does | Repo |
|---|---|---|
| 🌐 **Web app** (this repo) | Full-screen study mode: side-by-side player + notes + AI chat + PDF export | `./Studytube` |
| 🧩 **Chrome extension** | Quick capture button inside YouTube, floating note panel, on-device Gemini Nano chat | [Install from Chrome Web Store](https://chromewebstore.google.com/detail/studytube/ahfimhcgkfkejfldhgcbainonpmngnph) · [Source](https://github.com/umeshSinghVerma/Studytube-Extension) |
| 📱 **Android app** | Share a video from any app → watch + capture + hybrid AI chat → export PDF | [Source](https://github.com/umeshSinghVerma/StudyTube-Testing-App) |

---

## 🚀 What it does

- ✍️ **Timestamped Notes** — snapshot any video moment; captures are
  deep-linked back to the exact second in the PDF
- 📂 **Playlist Notes** — merge notes from an entire playlist into one
  organized study guide
- 🤖 **Hybrid-AI Chat** — ask questions grounded in the captured notes;
  routes through **on-device Gemini Nano** when Chrome supports it
  (free, offline, private), falls back to **Firebase AI Logic cloud**
  transparently
- 📝 **One-click study tools** — flashcards, summaries, review sheets
  generated from your notes
- 🔗 **`@note1` syntax** — mention specific captures in your AI prompts
  to ground the response in exact moments
- 📄 **Interactive PDFs** — every timestamp in the PDF is clickable and
  jumps to the YouTube video at that exact time

---

## 🧠 Hybrid AI architecture (the hackathon story)

Every AI request goes through a single wrapper in
[`lib/firebase/ai.ts`](./lib/firebase/ai.ts) that routes between:

```
                ┌─────────────────────────────────────┐
                │  User action: "summarize @note1"    │
                └───────────────┬─────────────────────┘
                                │
                                ▼
                 ┌────────────────────────────┐
                 │   buildHybridModel()       │
                 │   (lib/firebase/ai.ts)     │
                 └────────┬───────────────────┘
                          │
             ┌────────────┴────────────┐
             ▼                         ▼
   ┌───────────────────┐     ┌──────────────────────┐
   │ Chrome Prompt API │     │ Firebase AI Logic    │
   │ Gemini Nano       │     │ Google AI backend    │
   │ ON-DEVICE         │     │ CLOUD                │
   │ (free, offline,   │     │ (App Check–gated,    │
   │  private)         │     │  free tier)          │
   └─────────┬─────────┘     └──────────┬───────────┘
             │                           │
             ▼                           ▼
       source: 'on-device'         source: 'cloud'
                          ╲       ╱
                           ╲     ╱
                            ▼   ▼
                   ┌─────────────────┐
                   │   UI badge      │
                   │ "answered by X" │
                   └─────────────────┘
```

**Why this matters**: on Chrome 128+ with hardware support, your AI
answers never leave your laptop. On everything else, the cloud fallback
is seamless — the user never sees an error, just a different badge.

---

## 🛠️ How to Use StudyTube

### Step 1: Pick any YouTube video

Open [studytube-beta.vercel.app](https://studytube-beta.vercel.app), paste
a YouTube URL, and start watching in a distraction-free dark player.

![video player](https://github.com/user-attachments/assets/c027501b-8826-4edb-94af-019ddfe52c93)

### Step 2: Take timestamped notes

Click the capture button to snapshot the current frame with an auto-attached
timestamp. Add your own note text alongside.

<table>
  <tr>
    <td><img src="https://github.com/user-attachments/assets/0387e2d6-81c4-4e8f-9545-658513cbb181" width="100%"/></td>
    <td><img src="https://github.com/user-attachments/assets/43ddf5aa-7545-4e2c-b821-c784bf1d3106" width="100%"/></td>
  </tr>
</table>

### Step 3: Chat with hybrid AI about specific notes

Reference your captures with `@note1`, `@note2` syntax. The AI grounds its
answer in those exact moments and shows which engine answered (on-device
Nano or cloud Gemini).

<table>
  <tr>
    <td><img src="https://github.com/user-attachments/assets/45a38783-d1e2-4602-95b8-d2c9e898c9ec" width="100%"/></td>
    <td><img src="https://github.com/user-attachments/assets/c2542b0b-2dde-47b0-9294-318eb56c6187" width="100%"/></td>
  </tr>
</table>

### Step 4: Generate study materials

Turn your notes into flashcards, summaries, or full study guides with one
click — all powered by the hybrid-AI wrapper.

<table>
  <tr>
    <td><img src="https://github.com/user-attachments/assets/59c27a8c-76b8-4c1b-8b59-727a26344acf" width="100%"/></td>
    <td><img src="https://github.com/user-attachments/assets/c72b25a0-8f0d-469e-9d21-43d93e67215d" width="100%"/></td>
  </tr>
</table>

---

## 🧰 Tech stack

| Layer | Tech |
|---|---|
| Framework | [Next.js 14.2](https://nextjs.org) (App Router, SSR) |
| Hosting | [Vercel](https://vercel.com) (free tier) |
| UI | [Tailwind CSS](https://tailwindcss.com) + [shadcn/ui](https://ui.shadcn.com) + [Radix UI](https://www.radix-ui.com) primitives |
| AI (on-device) | [Chrome Prompt API](https://developer.chrome.com/docs/ai/prompt-api) — Gemini Nano via `LanguageModel` |
| AI (cloud) | [Firebase AI Logic](https://firebase.google.com/docs/ai-logic) with Google AI backend (free tier) |
| Auth | Firebase Authentication — Google Sign-In (popup + redirect fallback for Chrome 3rd-party cookie block) |
| Attestation | Firebase App Check (debug token for hackathon submission per rules) |
| DB | Firestore (notes, captures, playlists) |
| PDF | [`@react-pdf/renderer`](https://react-pdf.org) |
| Captions / transcripts | `youtube-caption-extractor` → **falls back to extension bridge when Vercel IPs are blocked by YouTube** |

---

## ⚙️ Setup — run locally

```bash
git clone <this-repo>
cd Studytube

# 1. Install deps
npm install

# 2. Create your env file
cp .env.example .env.local
# edit .env.local — see "Environment variables" below

# 3. (Optional) point at your own Firebase project — the committed
#    defaults already work against the hackathon project
#    study-kit-8184c

# 4. Run
npm run dev
# → http://localhost:3000
```

### Environment variables

Every value has a safe default baked in — you only need to override if
you're pointing at your own Firebase project. See
[`.env.example`](./.env.example) for the full documented list.

| Key | What |
|---|---|
| `NEXT_PUBLIC_FIREBASE_*` | Project config (API key, project ID, etc.) |
| `NEXT_PUBLIC_APPCHECK_DEBUG_TOKEN` | App Check debug token (see Firebase Console → App Check → Manage debug tokens) |
| `NEXT_PUBLIC_SUPABASE_*` | Only if you want to swap Firestore for Supabase (toggle via `NEXT_PUBLIC_DB_BACKEND=supabase`) |

**None of the committed values are secret**. The Firebase Web API key is
public by design (protected by App Check). The Supabase `anon` key is
also public by design (protected by RLS).
**Never** commit a Firebase service-account JSON, Supabase `service_role`
key, or any `.env*` file — the `.gitignore` blocks these as a safety net.

### Deploy to Vercel

1. Fork the repo
2. Import into Vercel → auto-detects Next.js
3. (Optional) Add `NEXT_PUBLIC_FIREBASE_*` overrides if using your own project
4. Add your deployment URL to:
   - [Firebase Console → Authentication → Authorized domains](https://console.firebase.google.com/project/study-kit-8184c/authentication/settings)
   - [Google Cloud Console → Credentials → OAuth Client → Authorized redirect URIs](https://console.cloud.google.com/apis/credentials): `https://<your-url>/__/auth/handler`

The `vercel.json` in this repo rewrites `/__/auth/*` through to
`firebaseapp.com` so Firebase Auth cookies become first-party — this
fixes the Chrome 3rd-party-cookie sign-in loop that otherwise breaks on
every Vercel deployment.

---

## ⚡ Challenges We Ran Into

- 🕒 **Deep-linking timestamps in PDFs** — each capture's timestamp had to
  survive PDF generation and remain clickable back to the exact YouTube
  moment
- 🌐 **YouTube blocks Vercel IPs** — the `/api/transcript` route fails
  from datacenter IPs. We built a `postMessage` bridge so the StudyTube
  Chrome extension (running on the user's residential IP) can fetch
  transcripts on the web app's behalf
- 🔐 **Chrome 3rd-party cookie block** — Firebase Auth popups + redirects
  silently failed on `.vercel.app`. Fixed with a `/__/auth/*` rewrite +
  dynamic `authDomain` so Firebase cookies become first-party
- 🧠 **Hybrid inference UX** — users shouldn't care which model answers;
  the wrapper transparently switches and the UI just shows a tiny badge
- 📂 Handling large transcripts + many notes without pegging the browser
  main thread

## 🎉 Accomplishments We're Proud Of

- 🌐 True hybrid inference that works offline when Nano is available and
  degrades gracefully to cloud otherwise
- 📝 A single Firebase backend serving three surfaces (web + extension +
  Android) with shared sign-in and shared notes
- 📄 Interactive clickable-timestamp PDFs that actually make revision
  faster
- 🧩 A website ↔ extension `postMessage` bridge that solves the Vercel
  transcript-blocking problem without any paid APIs

## 📚 What We Learned

- 🤝 Balancing feature complexity with user-friendliness is the whole job
- 🧠 Hybrid inference is production-ready today for Chrome users on
  modern hardware
- 🌍 Shipping to three surfaces means designing the data model once and
  treating each surface as a view
- 🚀 Users notice latency more than cleverness — on-device Nano's
  instant-start feels magical even when the model is less capable

## 🚀 What's Next

- 📱 Native iOS surface (Swift + Firebase)
- 🗣️ Voice queries + text-to-speech responses
- 🤝 Shared study groups: co-notes on the same video with live cursors
- 🔊 Audio-only mode for podcasts and lecture recordings

---

## 📂 Project structure

```
Studytube/
├── app/
│   ├── api/transcript/route.ts     — server-side YouTube captions (blocked on Vercel; falls back to extension bridge)
│   ├── dashboard/learn/            — the main study screen
│   └── layout.tsx                  — root layout + providers
├── components/
│   ├── ai-assistant.tsx            — chat UI with source badges
│   ├── video-section.tsx           — player + capture button
│   └── providers/                  — Firebase auth + theme contexts
├── lib/
│   ├── firebase/
│   │   ├── config.ts               — dynamic authDomain fix for Vercel
│   │   ├── auth.ts                 — popup → redirect fallback
│   │   ├── ai.ts                   — hybrid AI wrapper (THE CORE FILE)
│   │   └── appCheck.ts             — debug-token App Check init
│   ├── extension-bridge.ts         — talks to the StudyTube Chrome extension for transcripts
│   ├── get-youtube-transcript.ts   — server-side caption fetcher
│   └── transcript-rag.ts           — chunk + BM25 retrieval for grounding
├── vercel.json                     — /__/auth/* rewrite (fixes Chrome 3rd-party cookie)
└── .env.example                    — documented env overrides (safe to commit)
```

## 📄 License

Hackathon entry — all rights reserved during judging. Post-hackathon
licensing to be determined.

---

<div align="center">

**Built with ❤️ for students who learn from YouTube.**

[🌐 Live Demo](https://studytube-beta.vercel.app) ·
[🧩 Chrome Extension](https://chromewebstore.google.com/detail/studytube/ahfimhcgkfkejfldhgcbainonpmngnph) ·
[📱 Android App](https://github.com/umeshSinghVerma/StudyTube-Testing-App)

</div>
