# CarePilot AI — updated project package

This archive contains the current CarePilot AI project sources and the GitHub-based Google Colab launcher. The launcher keeps the existing repository URL and clones it on each run; it does not ask you to upload a project archive.

## Current speech/voice fixes

- Uses a PyAV 18.1.1 compatibility pin (`av>=18.1.1,<19`) for the current faster-whisper decoder.
- Records finalized five-second MediaRecorder chunks and uploads them sequentially.
- Displays a real microphone waveform from the browser's Web Audio analyser, with capture/upload/transcription/error states.
- Transcription is near-live per five-second clip; it is not word-by-word streaming.
- Uses authenticated Express-to-FastAPI proxying and a private shared service token.
- Adds an end-to-end synthetic audio probe through Express → FastAPI → FFmpeg → faster-whisper before exposing the frontend.
- Detects both a visible CUDA device and the actual CUDA 12 runtime libraries. A detected T4 alone is not treated as proof that cuBLAS is available.
- On GPU runtimes, installs NVIDIA's `nvidia-cublas-cu12` and `nvidia-cudnn-cu12==9.*` wheels only when required, adds their library directories to `LD_LIBRARY_PATH` for the FastAPI child process, and tests that `libcublas.so.12` and `libcudnn.so.9` load.
- If CUDA libraries cannot be loaded, it deliberately selects CPU INT8 so transcription can still work instead of failing with `libcublas.so.12 is not found`.
- FastAPI repeats the cuBLAS/cuDNN check and has its own CPU fallback if started outside the supplied launcher.
- Uses Vite production build + Preview on port 4173; it does not start the HMR development server on 5173.

## Existing GitHub workflow

The launcher uses the existing repository:

`https://github.com/tftayyab/Clinic-Management-System.git`

It keeps local demo mode by default (`MONGODB_URI` is blank). If you later want Atlas, set `MONGODB_URI` in the private Colab environment. Secrets are not written into frontend assets.

## Running in Colab

1. Open `CarePilot_GitHub_Colab.ipynb` from this package in Google Colab.
2. Run its single setup cell. It clones the existing GitHub repository and applies the compatible source changes to that checkout.
3. The launcher installs/checks FFmpeg, Node, Python speech dependencies, PyAV 18.1.1, optional CUDA runtime wheels, and the existing Ollama model.
4. It verifies the speech token and authenticated proxy, loads the speech model, and runs a synthetic audio upload through the complete transcription route.
5. It only shows the frontend link after the synthetic transcription test succeeds. The frontend is served by Vite Preview on port 4173.

If the T4 CUDA runtime is not available, the launcher prints `CPU INT8 fallback` rather than falsely claiming GPU inference. The actual microphone and live Urdu/English transcription must still be checked in the browser.

## Notes

- Voice embeddings are private to the current Colab runtime and must be re-enrolled after a full runtime reset.
- Voice matching is an estimate, not identity authentication. Doctors must review speaker labels and all clinical content.
- Do not use demo credentials or unreviewed AI output with real patient records. Complete a security/privacy review before production use.


## Patch compatibility

The setup patcher now locates the FastAPI `health()` function and transcription exception handler using Python AST structure rather than exact source-text matching. It preserves existing FastAPI route decorators, supports already-edited health responses, and is idempotent when the setup cell is rerun.
