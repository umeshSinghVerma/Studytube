# 🎬 StudyTube — Hackathon Demo & Pitch Guide

Everything you need to pitch, demo, and submit StudyTube for the
[`#BuildHybridAI 2026`](https://devpost.com/) hackathon.

<div align="center">

[![Live Demo](https://img.shields.io/badge/Live_Demo-studytube--beta.vercel.app-black?style=for-the-badge&logo=vercel)](https://studytube-beta.vercel.app)
[![Chrome Extension](https://img.shields.io/badge/Chrome_Web_Store-live-4285F4?style=for-the-badge&logo=google-chrome)](https://chrome.google.com/webstore)

</div>

---

## 🎯 One-line pitch

> StudyTube turns any YouTube video into an AI-powered study guide — with
> notes, flashcards, and PDF exports — across web, Chrome extension, and
> Android, all powered by hybrid on-device + cloud Gemini inference.

---

## ⏱ 30-second elevator pitch

> Students spend hours pausing YouTube videos to take notes, then more
> hours organizing those notes before exams. **StudyTube** cuts that
> loop: one click captures a frame + timestamp with your note attached,
> an AI chat grounds answers in the captures you made, and one more
> click exports everything as a clickable-timestamp PDF study guide.
>
> We ship on **three surfaces — web, Chrome extension, and Android** —
> all sharing the same Firebase backend, so notes follow you across
> devices. Every AI call routes through a **hybrid inference wrapper**
> that uses on-device Gemini Nano when available (free, offline,
> private) and falls back to Firebase AI Logic cloud Gemini otherwise.
> The user never sees an error, just a tiny badge showing which engine
> answered.

---

## 🎤 2-minute demo script (for a recording)

### Beat 1 — The problem (10s)

> "Students watch hours of YouTube learning content, but revising it
> is painful. You pause, screenshot, paste into Word, scramble to add
> context — and when you actually hit a doubt, there's no one to ask."

### Beat 2 — Show the web app (40s)

1. Open [studytube-beta.vercel.app](https://studytube-beta.vercel.app) in Chrome
2. Sign in with Google → show the dashboard
3. Paste a YouTube URL (e.g. a short Khan Academy / 3Blue1Brown video)
4. On the Learn page:
   - Play a few seconds → click **Capture** → add a note
   - Capture 2–3 more frames at different timestamps
5. Switch to the **Chat** tab:
   - Type: `Explain @note1 in simpler terms`
   - Point out the **source badge** (`on-device` / `cloud`) on the response
6. Switch to the **Summary** tab → generate a summary
7. Click **Export PDF** → open the PDF → click any timestamp → show it
   deep-links back to the YouTube video at that exact second

### Beat 3 — Chrome extension (25s)

1. Switch tabs to a YouTube video
2. Point out the **snapshot button** on the player controls
3. Click it → the note card slides out with the current frame + timestamp
4. Open the extension popup → show the Chat tab with the same hybrid-AI
   badges
5. "Same account, same notes — the extension just gives you a faster
   capture button right inside YouTube."

### Beat 4 — Android (25s)

1. Open the Android app (or screen-mirror it to your laptop)
2. Open YouTube app → share any video → tap **StudyTube** in the share sheet
3. Show the dark distraction-free player
4. Capture a frame with a note
5. Open the **Chat** tab → ask a question → show logcat with
   `source=ON_DEVICE` or `source=CLOUD`
6. "Same notes, same account, now on mobile."

### Beat 5 — The pitch (20s)

> "Three surfaces, one Firebase backend, hybrid inference everywhere.
> On Chrome 128+ or Android 15 QPR2+ with AICore, your AI answers never
> leave your device. On everything else, cloud fallback is seamless —
> the user sees exactly one UI, just different source tags in the badge."

---

## 🏆 Judging criteria talking points

### 💡 Innovation

- **Three-surface Firebase backend** — most hackathon entries ship one
  surface; we ship three that share sign-in and data via a single
  Firestore schema
- **Chrome extension ↔ web app `postMessage` bridge** — a novel
  workaround for YouTube blocking Vercel's datacenter IPs. The extension
  acts as a residential-IP proxy for the Vercel-hosted web app, with
  zero third-party API costs
- **Pinned App Check debug token on Android** — a technique for keeping
  one debug UUID stable across all developer installs (vs. the SDK
  default of generating a new one every clean install)
- **Hybrid inference transparency** — the UI shows source badges on
  every response so users build intuition about where their AI answers
  come from

### 🏗 Technical execution

- **Full TypeScript strict mode** across web + extension
- **Kotlin coroutines + Jetpack Compose** on Android, all suspending
  functions, no callback hell
- **App Check authentication** on every AI Logic call — no unprotected
  free-tier abuse
- **Offline-first Android** with Room DB primary, Firestore sync
  secondary — the app works without network
- **Firebase Auth popup ↔ redirect fallback** — handles Chrome's
  third-party cookie block via a `vercel.json` rewrite proxying
  `/__/auth/*` through the Vercel domain for same-origin cookies

### 🤖 Hybrid AI usage

Every surface implements hybrid inference:

| Surface | On-device engine | Cloud fallback |
|---|---|---|
| Web app | Chrome Prompt API (Gemini Nano) | Firebase AI Logic (Google AI backend) |
| Chrome extension | Chrome Prompt API (Gemini Nano) | Firebase AI Logic (Google AI backend) |
| Android app | AICore (Gemini Nano, Android 15 QPR2+) | Firebase AI Logic (Google AI backend) |

- **Grounded RAG** — before each AI call, we chunk + BM25-index the
  transcript and inject the top-6 chunks as grounding context. This
  makes Nano's tiny ~6k-token window usable for 30-minute videos
- **Streaming responses** on both engines — the UI shows tokens as they
  arrive, not after the full response completes

### 🎨 Design

- **Dark mode first**, both surfaces use the same color tokens
- **Material 3** on Android with dynamic color support
- **shadcn/ui + Radix primitives** on web + extension for accessible,
  keyboard-navigable components
- **Interactive PDFs** with clickable timestamps that jump back to the
  YouTube video — not just a static screenshot dump

### 🌍 Impact

- **Free to use** — hackathon traffic levels fit comfortably within
  Firebase Spark + AI Logic free tier + Google AI free tier. No credit
  card required
- **Privacy-preserving** — when hybrid inference routes to on-device,
  your transcripts + notes never leave your browser / phone
- **Offline-capable** — the Android app works entirely offline; sync
  is additive

---

## 🎥 Recording checklist

Before you hit record:

- [ ] Sign out of personal Google accounts on the recording browser,
      sign in with a demo account that has 1–2 captured playlists ready
- [ ] Pre-load a short video (90s–3min) you've captured 3+ notes against,
      so the chat + PDF demos aren't empty
- [ ] Open [Firebase Console → App Check → Debug tokens](https://console.firebase.google.com/project/study-kit-8184c/appcheck/apps)
      in a tab in case you need to add a judge's token live
- [ ] Mute browser notifications
- [ ] Zoom browser to 125% so buttons are readable in the final video
- [ ] On Android, enable "Show taps" in Developer options so viewers
      can see where you're tapping
- [ ] If demoing on-device inference, verify Chrome Prompt API is
      available: open DevTools console → `await LanguageModel.availability()`
      should return `"available"`. If not, download the model via
      `chrome://components` → Optimization Guide On Device Model

Target length: **90 seconds for the pitch video, 3 minutes for the
full walkthrough**.

---

## 📦 Submission package

When uploading to Devpost / hackathon platform:

1. **Live URL**: https://studytube-beta.vercel.app
2. **Chrome Web Store URL**: *(paste your store listing URL)*
3. **GitHub repos**:
   - Web: *(your repo URL)*
   - Extension: *(your repo URL)*
   - Android: https://github.com/umeshSinghVerma/StudyTube-Testing-App
4. **Demo video** (90s): *(YouTube or Loom link)*
5. **Full walkthrough** (3min): *(YouTube or Loom link)*
6. **Screenshots**: 4–6 PNGs showing each surface

### Tags / categories to select

- Education
- Productivity
- AI / Machine Learning
- Firebase
- Chrome Extension
- Android

---

## 🔗 Quick links

### Surfaces

| | |
|---|---|
| 🌐 Live web app | https://studytube-beta.vercel.app |
| 🧩 Chrome extension | *(your Chrome Web Store URL)* |
| 📱 Android repo | https://github.com/umeshSinghVerma/StudyTube-Testing-App |

### Firebase project (study-kit-8184c)

| | |
|---|---|
| Console home | https://console.firebase.google.com/project/study-kit-8184c |
| Authentication | https://console.firebase.google.com/project/study-kit-8184c/authentication/users |
| Authorized domains | https://console.firebase.google.com/project/study-kit-8184c/authentication/settings |
| Firestore | https://console.firebase.google.com/project/study-kit-8184c/firestore |
| App Check (debug tokens) | https://console.firebase.google.com/project/study-kit-8184c/appcheck/apps |
| AI Logic | https://console.firebase.google.com/project/study-kit-8184c/ailogic |

### Google Cloud (OAuth)

| | |
|---|---|
| OAuth credentials | https://console.cloud.google.com/apis/credentials?project=study-kit-8184c |

### Docs

| | |
|---|---|
| Web README | [`Studytube/README.md`](./README.md) |
| Extension README | [`../Studytube-Extension/README.md`](../Studytube-Extension/README.md) |
| Android README | [`../StudyTube-App/README.md`](../StudyTube-App/README.md) |
| Android hybrid-AI deep dive | [`../StudyTube-App/HYBRID_AI_SETUP.md`](../StudyTube-App/HYBRID_AI_SETUP.md) |

---

## 🚨 Pre-demo troubleshooting

If something breaks right before the demo:

| Symptom | Fix |
|---|---|
| Vercel sign-in loops forever | Hard-reload (Cmd+Shift+R). If still broken, check that `vercel.json` is deployed |
| `access_denied` / `redirect_uri_mismatch` | Your current URL isn't in Google Cloud Console → OAuth → Authorized redirect URIs. Add it |
| No transcript shown on Vercel | Install the StudyTube Chrome extension — it acts as a residential-IP transcript proxy for the web app |
| Extension says "sign-in in progress" forever | Close any open Google OAuth tabs, reload extension in `chrome://extensions`, try again |
| Android chat says `source=CLOUD` only | Expected on pre-Android-15-QPR2 devices — cloud fallback is working correctly. To demo on-device, use a Pixel 9 / Samsung S24 or newer |

---

<div align="center">

**Built with ❤️ for students who learn from YouTube.**

</div>
