# PeeGee TTS Lab

Standalone browser-only evaluation workspace. It does not modify or import the production TEAM RER app.

## Open

Serve this folder over HTTPS or localhost; do not open `index.html` using `file://`, because browser module workers and model requests require a secure origin.

## Engines

- **Kokoro 82M** via `kokoro-js`, quantized Q8. Female voice presets are provided for auditioning.
- **Supertonic TTS** via Transformers.js 3.8.1, using the published female F1 speaker embedding.

Models are downloaded from public Hugging Face/CDN endpoints on first use. Browser cache may retain model files for later sessions. The actual download size depends on model files and runtime caching.

## Test plan

1. Load each engine on desktop Chrome/Edge and Android Chrome.
2. Record first-load time and repeat-load time.
3. Generate the same greeting, vehicle answer, fallback, and Taglish samples.
4. Compare naturalness, pronunciation, generation latency, playback stability, memory use, and whether the UI remains responsive.
5. Do not integrate into PeeGee until the chosen model passes the device and speech-quality checks.

## Language note

The selected model cards primarily document English. Taglish samples are exploratory stress tests; this lab does not claim native Filipino support.

## Privacy

Text is processed locally in the browser after downloading model/runtime assets. This prototype has no TEAM RER backend endpoint and does not send test text to an application server.