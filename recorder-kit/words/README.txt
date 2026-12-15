Bridgehead Recorder: Get words (speech to text made on the device)

Rule: nothing here talks to any other server. Every file below is served from this site,
kept on the phone after the first download, and works with no signal after that.

What it is
- bh-words.js: the page helper. BHWords.run(blob) turns a saved recording into lines of words
  on the phone. BHWords.decode16k(blob) gives 16 kHz mono audio (used for training clips).
- words-worker.js: the engine starter, built from src/words-worker.mjs + src/words-core.mjs with
  onnxruntime-web 1.31.0-dev.20260914-8d85527a0 (MIT, Microsoft; its wasm bundle build) and
  llama-tokenizer-js 1.2.2 (MIT, belladore.ai; turns the engine's numbers into words), bundled with esbuild.
- m2/ort-wasm-simd-threaded.wasm: ONNX Runtime Web (MIT), same version.
- m2/moonshine-tiny/: Moonshine tiny, 8-bit (MIT, Useful Sensors). Not an OpenAI model.
  Taken from the maker's npm package @moonshine-ai/moonshine-js 0.1.29 (MIT).

Model files checked against the maker's Hugging Face page (UsefulSensors/moonshine,
onnx/merged/tiny/quantized) on 15 Dec 2026, SHA-256:
  encoder_model.onnx         c6fc4b7bc5af75c0591fd157a1f3829b533d18e9769a888fd95a62e470dd4f4a
  decoder_model_merged.onnx  eed87831c3a6103534aae7d47a5d485025c659a1323901513961c39fe8a1a367

Build (from a folder that has onnxruntime-web and esbuild installed):
  esbuild src/words-worker.mjs --bundle --format=esm --minify --platform=browser \
    --alias:llama-tokenizer-js=<path>/llama-tokenizer.js \
    --alias:onnxruntime-web/wasm=<path>/onnxruntime-web/dist/ort.wasm.bundle.min.mjs \
    --outfile=words-worker.js

Upgrades: put a new engine in a new folder (m3/), change DIR and STORE in words-worker.mjs and the
cache name in bh-words.js. Phones then download it once, and the old store is removed.
Our own engine later: train on the zips from Saved > Save training set (audio clips + checked words).
