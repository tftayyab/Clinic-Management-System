# CarePilot AI — CUDA runtime hotfix test report

## Root cause in the supplied Colab log

CTranslate2 detected the Tesla T4 (`get_cuda_device_count() == 1`) and the launcher selected CUDA, but the speech worker could not load `libcublas.so.12`. Device enumeration checks the NVIDIA driver; it does not prove that CUDA 12 cuBLAS and cuDNN 9 user-space libraries are installed and visible to the dynamic linker.

The faster-whisper upstream installation guidance explicitly requires cuBLAS for CUDA 12 and cuDNN 9 for CUDA 12, and documents installing `nvidia-cublas-cu12` plus `nvidia-cudnn-cu12==9.*` and setting `LD_LIBRARY_PATH` before launching Python: https://github.com/SYSTRAN/faster-whisper#gpu .

## Changes in this package

- Adds conditional NVIDIA CUDA runtime wheel installation only when a CUDA-capable GPU is detected and the libraries do not already load.
- Locates NVIDIA wheel library directories and passes them through `LD_LIBRARY_PATH` to the FastAPI child process before Python starts.
- Verifies `ctypes.CDLL('libcublas.so.12')` and `ctypes.CDLL('libcudnn.so.9')` before selecting CUDA.
- Selects CUDA only when both CTranslate2 sees a GPU and the CUDA libraries load. Otherwise it selects CPU INT8.
- Adds a defensive FastAPI-level fallback to CPU INT8 if the speech service is launched outside the supplied Colab launcher without the required libraries.
- Reports the actual selected runtime in the FastAPI health response and launcher summary.
- Retains the existing PyAV <19 fix, authenticated speech proxy, five-second clip workflow, real microphone waveform, synthetic audio upload probe, and Vite production preview on port 4173.
- Preserves the specified GitHub repository URL and local demo mode by default.

## Checks performed in this environment

- `COLAB_SETUP.py` Python syntax compilation: passed.
- FastAPI `speech/app/main.py` Python syntax compilation: passed.
- Embedded notebook cell syntax compilation: passed.
- Notebook JSON parsing and equality between embedded setup cell and `COLAB_SETUP.py`: passed.
- Embedded GitHub source patcher Python syntax compilation: passed.
- CUDA library path-probe code syntax and execution: passed (the build environment has no NVIDIA wheel packages, so it correctly returns no CUDA package paths).
- Node `--check` on Express and clinical analysis modules: passed.
- Clinical action/measurement unit tests: 5 passed, 0 failed.
- ZIP integrity and required project files: passed (22 files).

## Not verified here

This environment has no access to the user's live Colab T4 runtime, so it cannot verify installation of the large NVIDIA wheels, real cuBLAS/cuDNN dynamic loading on that T4, the full faster-whisper GPU synthetic audio probe, or browser microphone capture. The updated Colab notebook performs those checks in the user's runtime and will use CPU INT8 if the CUDA libraries still cannot load.


## Patcher regression checks

- Applied to an original GitHub-style source snapshot with the original health response: passed.
- Applied to a branch-variant health response with an additional field/format difference: passed.
- Re-applied to the already-patched source: no changes; idempotency passed.
- AST parse of patched FastAPI source: passed.
- Notebook setup cell and standalone launcher match byte-for-byte: passed.
- Original GitHub URL remains configured: passed.
