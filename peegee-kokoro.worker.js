import { KokoroTTS } from "https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js";

const MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";
let engine = null;
let enginePromise = null;
let latestRequestId = 0;
let speechQueue = Promise.resolve();

function postProgress(message, progress = null) {
  self.postMessage({ type: "progress", message, progress });
}

async function loadEngine() {
  if (engine) return engine;
  if (!enginePromise) {
    enginePromise = (async () => {
      const mobile = /Android|iPhone|iPad|iPod/i.test(self.navigator?.userAgent || "");
      const configurations = [];

      // Keep mobile inference on single-threaded WASM inside this worker.
      // This protects the chat UI and uses the smaller Q4 model on phones.
      if (!mobile && self.navigator?.gpu && typeof self.navigator.gpu.requestAdapter === "function") {
        try {
          if (await self.navigator.gpu.requestAdapter()) {
            configurations.push({ device: "webgpu", dtype: "fp32" });
          }
        } catch (error) {
          console.debug("PeeGee WebGPU adapter unavailable; trying WASM.", error);
        }
      }
      configurations.push({ device: "wasm", dtype: mobile ? "q4" : "q8" });

      let lastError = null;
      for (const configuration of configurations) {
        try {
          postProgress("Preparing neural voice (" + configuration.device.toUpperCase() + ")…");
          configuration.progress_callback = progress => {
            if (!progress) return;
            const percent = Number(progress.progress);
            if (progress.status === "progress_total" && Number.isFinite(percent)) {
              postProgress("Downloading PeeGee voice · " + Math.round(percent) + "%", percent);
            } else if (progress.status === "progress" && Number.isFinite(percent)) {
              postProgress("Downloading voice file · " + Math.round(percent) + "%", percent);
            } else if (progress.status === "initiate" || progress.status === "download") {
              postProgress("Downloading PeeGee voice files…");
            } else if (progress.status === "done") {
              postProgress("Voice files downloaded. Preparing engine…", 100);
            }
          };
          const model = await KokoroTTS.from_pretrained(MODEL_ID, configuration);
          engine = model;
          self.postMessage({ type: "ready", device: configuration.device });
          return model;
        } catch (error) {
          lastError = error;
          console.warn("PeeGee Kokoro " + configuration.device + " initialization failed.", error);
        }
      }
      throw lastError || new Error("No supported Kokoro runtime is available.");
    })().catch(error => {
      enginePromise = null;
      throw error;
    });
  }
  return enginePromise;
}

async function generateSpeech(id, text) {
  try {
    const model = await loadEngine();
    if (id !== latestRequestId) {
      self.postMessage({ type: "cancelled", id });
      return;
    }
    postProgress("Generating PeeGee's natural voice…", 100);
    const audio = await model.generate(text, { voice: "af_heart", speed: 0.96 });
    if (id !== latestRequestId) {
      self.postMessage({ type: "cancelled", id });
      return;
    }
    // kokoro-js exposes PCM samples as audio.audio (sampling_rate).
    // Keep audio.data as a compatibility fallback for older builds.
    const source = audio?.audio ?? audio?.data;
    if (!(source instanceof Float32Array) || !source.length) {
      throw new Error("Kokoro returned an empty or unsupported audio buffer.");
    }
    const samples = source.slice();
    self.postMessage(
      { type: "audio", id, samples, samplingRate: Number(audio?.sampling_rate) || 24000 },
      [samples.buffer]
    );
  } catch (error) {
    self.postMessage({ type: "error", id, message: error?.message || String(error) });
  }
}

self.addEventListener("message", event => {
  const data = event.data || {};
  if (data.type !== "speak" || !Number.isSafeInteger(data.id)) return;
  latestRequestId = data.id;
  speechQueue = speechQueue.then(() => generateSpeech(data.id, String(data.text || "")));
});
