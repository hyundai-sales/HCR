const MODEL_ID = "onnx-community/Kokoro-82M-v1.0-ONNX";
const TRANSFORMERS_CACHE_NAME = "transformers-cache";

let KokoroTTSClass = null;
let kokoroImportPromise = null;
let modelAssetCache = null;
let persistentFetchInstalled = false;
let cachedModelWeightsPresent = false;
let cacheHitAnnounced = false;

let engine = null;
let enginePromise = null;
let latestRequestId = 0;
let speechQueue = Promise.resolve();

function isKokoroModelRequest(request) {
  if (!request || request.method !== "GET" || request.headers?.has("range")) return false;
  try {
    const url = new URL(request.url);
    const host = url.hostname.toLowerCase();
    const isHuggingFaceHost =
      host === "huggingface.co" ||
      host.endsWith(".huggingface.co") ||
      host === "hf.co" ||
      host.endsWith(".hf.co");
    if (!isHuggingFaceHost) return false;
    return url.pathname.includes("onnx-community/Kokoro-82M-v1.0-ONNX") ||
      url.pathname.includes("hexgrad/Kokoro-82M");
  } catch (_) {
    return false;
  }
}

function isKokoroWeightRequest(request) {
  if (!isKokoroModelRequest(request)) return false;
  try {
    return /\\.onnx$/i.test(new URL(request.url).pathname);
  } catch (_) {
    return false;
  }
}

async function installPersistentModelCache() {
  if (persistentFetchInstalled) return modelAssetCache;
  persistentFetchInstalled = true;

  const nativeFetch = self.fetch.bind(self);
  try {
    if (typeof caches !== "undefined") {
      modelAssetCache = await caches.open(TRANSFORMERS_CACHE_NAME);
      const storedRequests = await modelAssetCache.keys();
      cachedModelWeightsPresent = storedRequests.some(isKokoroWeightRequest);
    }
  } catch (error) {
    console.warn("PeeGee could not open the persistent Transformers cache.", error);
    modelAssetCache = null;
  }

  if (!modelAssetCache) {
    postProgress("Persistent model storage is unavailable; the browser may need to fetch voice files again.");
    return null;
  }

  // Use the same Cache Storage namespace as Transformers.js. This is a cache-first
  // safety net for Kokoro assets and does not create a second copy of the model.
  try {
    self.fetch = async (input, init) => {
      let request;
      try {
        request = input instanceof Request
          ? (init ? new Request(input, init) : input)
          : new Request(input, init);
      } catch (_) {
        return nativeFetch(input, init);
      }

      if (!isKokoroModelRequest(request)) return nativeFetch(input, init);

      try {
        const cached = await modelAssetCache.match(request);
        if (cached) {
          if (isKokoroWeightRequest(request)) cachedModelWeightsPresent = true;
          if (!cacheHitAnnounced) {
            cacheHitAnnounced = true;
            postProgress("Loading saved PeeGee voice model…");
          }
          return cached;
        }
      } catch (error) {
        console.debug("PeeGee model-cache lookup failed; using network fallback.", error);
      }

      const response = await nativeFetch(request);
      if (response && response.ok && response.status === 200 && !request.headers.has("range")) {
        try {
          await modelAssetCache.put(request, response.clone());
          if (isKokoroWeightRequest(request)) cachedModelWeightsPresent = true;
        } catch (error) {
          console.warn("PeeGee could not persist a downloaded model asset.", error);
        }
      }
      return response;
    };
  } catch (error) {
    console.warn("PeeGee could not install the persistent model-cache fetch layer.", error);
  }

  return modelAssetCache;
}

async function getKokoroTTSClass() {
  if (KokoroTTSClass) return KokoroTTSClass;
  if (!kokoroImportPromise) {
    kokoroImportPromise = (async () => {
      // Install the cache layer before importing Transformers.js through kokoro-js,
      // so the library captures the cache-aware fetch implementation.
      await installPersistentModelCache();
      const module = await import("https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js");
      if (typeof module.KokoroTTS !== "function") {
        throw new Error("The Kokoro TTS module did not expose KokoroTTS.");
      }
      KokoroTTSClass = module.KokoroTTS;
      return KokoroTTSClass;
    })().catch(error => {
      kokoroImportPromise = null;
      throw error;
    });
  }
  return kokoroImportPromise;
}

function postProgress(message, progress = null) {
  self.postMessage({ type: "progress", message, progress });
}

async function loadEngine() {
  if (engine) return engine;
  if (!enginePromise) {
    enginePromise = (async () => {
      const KokoroTTS = await getKokoroTTSClass();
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
          postProgress((cachedModelWeightsPresent ? "Loading saved PeeGee voice (" : "Downloading PeeGee voice (") + configuration.device.toUpperCase() + ")…");
          configuration.progress_callback = progress => {
            if (!progress) return;
            const percent = Number(progress.progress);
            if (progress.status === "progress_total" && Number.isFinite(percent)) {
              postProgress((cachedModelWeightsPresent ? "Loading saved voice · " : "Downloading voice · ") + Math.round(percent) + "%", percent);
            } else if (progress.status === "progress" && Number.isFinite(percent)) {
              postProgress((cachedModelWeightsPresent ? "Loading saved voice file · " : "Downloading voice file · ") + Math.round(percent) + "%", percent);
            } else if (progress.status === "initiate" || progress.status === "download") {
              postProgress(cachedModelWeightsPresent ? "Loading saved PeeGee voice files…" : "Downloading PeeGee voice files for first use…");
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
  if (data.type === "preload") {
    loadEngine().catch(error => {
      self.postMessage({ type: "preload-error", message: error?.message || String(error) });
    });
    return;
  }
  if (data.type !== "speak" || !Number.isSafeInteger(data.id)) return;
  latestRequestId = data.id;
  speechQueue = speechQueue.then(() => generateSpeech(data.id, String(data.text || "")));
});
