// Hybrid inference wrapper built on Firebase AI Logic — website edition.
//
// Direct port of the extension's `firebase/ai.ts`. Keep the two files in
// behavioral sync; the only differences are:
//   - App Check module path (`./appCheck` → `initializeWebAppCheck`)
//   - Firebase app accessor (`getFirebaseApp()` instead of a direct const)
//
// Routes every AI call through Firebase AI Logic hybrid inference:
//   - On-device Gemini Nano (Chrome Prompt API) when available — free,
//     offline, private, low latency.
//   - Cloud Gemini via Firebase AI Logic otherwise — no user API key
//     needed; App Check authenticates the request.
//
// Each result is annotated with `source: 'on-device' | 'cloud'` so the
// UI can show a badge explaining to the user where their answer came from.

"use client";

import {
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  ThinkingLevel,
  type AI,
  type GenerativeModel,
} from "firebase/ai";
import { getFirebaseApp } from "./config";
import { initializeWebAppCheck } from "./appCheck";

export type InferenceMode =
  | "prefer_on_device"
  | "only_on_device"
  | "only_in_cloud";

export type InferenceSource = "on-device" | "cloud" | "unknown";

/**
 * Tri-state availability of Chrome's on-device language model.
 * See extension ai.ts for the full rationale; identical semantics here.
 */
export type OnDeviceAvailability =
  | "available"
  | "downloadable"
  | "downloading"
  | "unavailable";

// Lazy singleton for the AI service.
let aiService: AI | null = null;
function getAiService(): AI {
  if (aiService) return aiService;
  // App Check MUST be initialized before any AI Logic call.
  initializeWebAppCheck();
  aiService = getAI(getFirebaseApp(), { backend: new GoogleAIBackend() });
  return aiService;
}

interface BuildHybridModelOpts {
  systemInstruction?: string;
  cloudModel?: string;
  mode?: InferenceMode;
  /**
   * BCP-47 language code for the response. Chrome's Prompt API (Gemini
   * Nano) requires this — otherwise it refuses to generate and logs
   * "No output language was specified in a LanguageModel API request".
   */
  outputLanguage?: "de" | "en" | "es" | "fr" | "ja";
}

/**
 * Build a hybrid generative model. Returned `model` exposes the normal
 * Firebase AI Logic methods (`generateContent`, `generateContentStream`,
 * `startChat`).
 */
export function buildHybridModel({
  systemInstruction,
  // `gemini-3.5-flash-lite` is the fastest Firebase AI Logic cloud
  // model — its default thinking level is MINIMAL (close to no
  // thinking), vs `gemini-3.8-flash` which defaults to MEDIUM and
  // CANNOT have thinking disabled (Gemini 3.x+ always thinks
  // dynamically — see https://firebase.google.com/docs/ai-logic/thinking).
  // For an educational chat panel the lite model is plenty capable
  // and gets replies back in 1–3s instead of 1–4min.
  cloudModel = "gemini-3.5-flash-lite",
  mode = "prefer_on_device",
  outputLanguage = "en",
}: BuildHybridModelOpts = {}): { model: GenerativeModel; mode: InferenceMode } {
  const ai = getAiService();

  // The Firebase AI Logic SDK reads `onDeviceParams.createOptions` — NOT
  // top-level `onDeviceParams`. Anything at the top level is silently
  // dropped before reaching Chrome's LanguageModel.create().
  const createOptions: Record<string, unknown> = {
    expectedOutputs: [{ type: "text", languages: [outputLanguage] }],
  };
  if (systemInstruction) {
    createOptions.initialPrompts = [
      { role: "system", content: systemInstruction },
    ];
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const model = getGenerativeModel(ai as any, {
    mode,
    inCloudParams: {
      model: cloudModel,
      ...(systemInstruction ? { systemInstruction } : {}),
      generationConfig: {
        // Force the FASTEST thinking level the model supports.
        //   - gemini-3.5-flash-lite: MINIMAL (close to no thinking) ✓
        //   - gemini-3.8-flash: LOW (MINIMAL rejected with 400)
        //   - gemini-4.x: LOW (thinkingBudget rejected)
        // Per docs (https://firebase.google.com/docs/ai-logic/thinking)
        // `thinkingBudget: 0` is a no-op on Gemini 3.x+ — must use
        // `thinkingLevel` instead. Picking LOW keeps us compatible
        // across every current model while minimizing latency.
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    },
    onDeviceParams: {
      createOptions,
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);
  return { model, mode };
}

interface HybridGenerateOpts {
  prompt: string;
  systemInstruction?: string;
  cloudModel?: string;
  mode?: InferenceMode;
}

/** One-shot generate. Returns the response text + inferred source. */
export async function hybridGenerate({
  prompt,
  systemInstruction,
  cloudModel = "gemini-3.5-flash-lite",
  mode = "prefer_on_device",
}: HybridGenerateOpts): Promise<{ text: string; source: InferenceSource }> {
  const { model } = buildHybridModel({ systemInstruction, cloudModel, mode });
  const result = await model.generateContent(prompt);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const text = (result as any)?.response?.text?.() ?? "";
  const source = inferSource(result, mode);
  return { text, source };
}

interface HybridStreamOpts extends HybridGenerateOpts {
  history?: string[];
  onChunk?: (chunk: string, source: InferenceSource) => void;
  /** Abort the in-flight stream. */
  signal?: AbortSignal;
}

/**
 * Streaming variant. Yields chunks via `onChunk` as they arrive and
 * returns the full text + inferred source when done.
 */
export async function hybridGenerateStream({
  prompt,
  history = [],
  systemInstruction,
  cloudModel = "gemini-3.5-flash-lite",
  mode = "prefer_on_device",
  onChunk,
  signal,
}: HybridStreamOpts): Promise<{ text: string; source: InferenceSource }> {
  const startedAt = Date.now();
  console.info("[hybridAI] stream request — mode:", mode, "prompt len:", prompt.length);
  const { model } = buildHybridModel({ systemInstruction, cloudModel, mode });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const chat = (model as any).startChat({
    history: history.map((message, index) => ({
      role: index % 2 === 0 ? "user" : "model",
      parts: [{ text: message }],
    })),
    // Re-pass generationConfig at the chat level too — some SDK versions
    // don't propagate the model-level config into the session, which is
    // what re-enables full thinking mode (= 2+ minute replies).
    generationConfig: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let result: any;
  try {
    console.info("[hybridAI] calling sendMessageStream…");
    // 5-min timeout. Firebase AI Logic Spark-tier latency is genuinely
    // slow (monitoring shows p95 ≈ 4min). Better to let it eventually
    // succeed than fail silently.
    result = await withTimeout(
      chat.sendMessageStream(prompt),
      300_000,
      "sendMessageStream"
    );
    console.info("[hybridAI] sendMessageStream returned after", Date.now() - startedAt, "ms");
  } catch (err) {
    console.error("[hybridAI] sendMessageStream threw — mode:", mode, err);
    throw err;
  }

  let fullText = "";
  let source: InferenceSource | null = null;
  let chunkCount = 0;

  try {
    for await (const chunk of iterateWithTimeout(result.stream, 300_000)) {
      if (signal?.aborted) {
        console.info("[hybridAI] stream aborted by caller after", chunkCount, "chunks");
        break;
      }
      chunkCount++;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const chunkText = (chunk as any)?.text?.() ?? "";
      if (!source) source = inferSource(chunk, mode);
      if (chunkText) {
        fullText += chunkText;
        if (onChunk && source) onChunk(chunkText, source);
      }
    }
  } catch (err) {
    console.error(
      "[hybridAI] stream iteration threw after", chunkCount, "chunks /",
      Date.now() - startedAt, "ms — source so far:", source, err
    );
    throw err;
  }

  console.info(
    "[hybridAI] stream done —", chunkCount, "chunks,", fullText.length,
    "chars, source:", source, "elapsed:", Date.now() - startedAt, "ms"
  );
  return { text: fullText, source: source ?? inferSource(null, mode) };
}

/** Reject if the promise doesn't settle within `ms` milliseconds. */
function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`[hybridAI] ${label} timed out after ${ms}ms`)),
      ms
    );
  });
  return Promise.race([p, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/** Per-chunk deadline for an async iterable — prevents mid-stream hangs. */
async function* iterateWithTimeout<T>(
  stream: AsyncIterable<T>,
  perChunkMs: number
): AsyncGenerator<T> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const iter = (stream as any)[Symbol.asyncIterator]();
  while (true) {
    const { value, done } = await withTimeout(
      iter.next() as Promise<{ value: T; done: boolean }>,
      perChunkMs,
      "stream.next"
    );
    if (done) return;
    yield value;
  }
}

/** Best-effort inference of which backend served a response. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function inferSource(result: any, mode: InferenceMode): InferenceSource {
  if (!result) {
    if (mode === "only_on_device") return "on-device";
    if (mode === "only_in_cloud") return "cloud";
    return "unknown";
  }
  const candidates = [
    result?.response?.inferenceSource,
    result?.response?.backend,
    result?.inferenceSource,
    result?.backend,
  ].filter(Boolean);
  const raw = candidates[0];
  if (raw) {
    const s = String(raw).toLowerCase();
    if (s.includes("device") || s.includes("local") || s.includes("nano")) {
      return "on-device";
    }
    if (s.includes("cloud") || s.includes("vertex") || s.includes("google")) {
      return "cloud";
    }
  }
  if (mode === "only_on_device") return "on-device";
  if (mode === "only_in_cloud") return "cloud";
  return "unknown";
}

/** Legacy boolean convenience. Prefer `getOnDeviceAvailability()`. */
export async function isOnDeviceAvailable(): Promise<boolean> {
  const s = await getOnDeviceAvailability();
  return s !== "unavailable";
}

/** Chrome's full availability state for on-device Gemini Nano. */
export async function getOnDeviceAvailability(): Promise<OnDeviceAvailability> {
  if (typeof window === "undefined") return "unavailable";
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const languageModel = (window as any)?.LanguageModel;
    if (!languageModel?.availability) return "unavailable";
    const raw: string = await languageModel.availability({
      expectedOutputs: [{ type: "text", languages: ["en"] }],
    });
    console.info("[hybridAI] on-device availability:", raw);
    if (
      raw === "available" ||
      raw === "downloadable" ||
      raw === "downloading" ||
      raw === "unavailable"
    ) {
      return raw;
    }
    return "unavailable";
  } catch (err) {
    console.warn("[hybridAI] availability check threw:", err);
    return "unavailable";
  }
}

/**
 * Pick the inference mode that will actually work right now.
 * `prefer_on_device` routes to cloud if Nano isn't fully installed,
 * so the user never waits several minutes for the Nano download.
 */
export function chooseEffectiveMode(
  userMode: InferenceMode,
  availability: OnDeviceAvailability
): InferenceMode {
  if (userMode === "only_in_cloud") return "only_in_cloud";
  if (userMode === "only_on_device") return "only_on_device";
  if (availability === "available") return "prefer_on_device";
  return "only_in_cloud";
}

/**
 * Trigger the on-device Gemini Nano download via the Firebase AI Logic
 * SDK's `initializeDeviceModel`. Progress is streamed as fractions 0..1.
 * Resolves once the model is fully ready. Idempotent.
 */
export async function downloadOnDeviceModel(
  onProgress: (fraction: number) => void
): Promise<void> {
  const current = await getOnDeviceAvailability();
  if (current === "available") {
    onProgress(1);
    return;
  }
  if (current === "unavailable") {
    throw new Error(
      "On-device model is not available in this Chrome build. " +
        "You need Chrome 128+ with the Prompt API flag enabled."
    );
  }
  const { model } = buildHybridModel({ mode: "only_on_device" });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (model as any).initializeDeviceModel((progressValue: number) => {
    onProgress(progressValue);
  });
}
