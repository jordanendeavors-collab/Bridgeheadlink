Bridgehead Recorder: Get words (on-device speech to text)

What it is
- bh-words.js: the page helper. BHWords.run(blob) turns a saved recording into lines of words on the phone.
- words-worker.js: the engine starter, built from words-worker.mjs + words-core.mjs with
  @huggingface/transformers 4.3.2 (Apache-2.0), bundled with esbuild, onnxruntime-web aliased to its wasm build.
- ort-wasm-simd-threaded.wasm / .mjs: ONNX Runtime Web (MIT), from onnxruntime-web 1.31.0-dev.20260914-8d85527a0.
- m1/Xenova/whisper-tiny/: Whisper tiny, 8-bit (Apache-2.0, OpenAI weights, Xenova ONNX export).

Model files checked against Hugging Face (Xenova/whisper-tiny) on 15 Dec 2026, SHA-256:
  onnx/encoder_model_quantized.onnx         fd9d995b9dcb0520f0dbf6cf68651af639fc385f594d9d876e69ca2802dc438e
  onnx/decoder_model_merged_quantized.onnx  6c0c125986b007d2e3734bec84c18bda0152071b90b87fadac6d7764499927a0

Nothing here talks to any other site. The audio never leaves the phone.
To change the model, put it in a new folder (m2/) so phones fetch it fresh.
