# ZERO STUDIO — ZERO COMPUTE ORCHESTRATOR

**Status:** first implementation committed on `feat/zero-compute-orchestrator`. The app-side package workflow and the two notebooks are implemented; live GPU inference has not yet been run from either notebook.

## Goal

Keep the selected production models instead of replacing them simply because compute is scarce:

- Image model: `SeeSee21/Z-Anime` (Diffusers pipeline in the current worker).
- Video model: `aidealab/AnimeGen-I2V`, based on `Wan-AI/Wan2.2-I2V-A14B-Diffusers` and the Wan2.2 Lightning LoRA.

Kaggle and Colab are temporary, interactive compute sessions. They are not permanent workers or a remotely controlled inference API. ZERO STUDIO therefore exports a portable task package and imports a portable result package.

## End-to-end workflow

1. In ZERO STUDIO, open **مركز الحوسبة**.
2. Choose image or video, choose Kaggle or Colab, enter the prompt, and attach a reference image for video.
3. Press **إنشاء حزمة المهمة وتنزيلها**. The browser downloads `zero-studio-job-<job-id>.zip`.
4. Run the matching notebook:
   - Kaggle: create a private Dataset containing the job ZIP, attach it with **Add Input**, enable GPU and Internet, then run all cells.
   - Colab: enable GPU under **Runtime → Change runtime type**, then upload the job ZIP when prompted.
5. The notebook saves `zero-studio-result-<job-id>.zip`. Download it from the notebook output.
6. Return to ZERO STUDIO → **مركز الحوسبة**, select the result ZIP, and import it. The app checks the result format, job ID, file type, file size, ZIP CRC and SHA-256 when WebCrypto is available. The image or MP4 is then stored in the local asset library.

A task is associated with the local project by its generated job ID. Keep the original local project data until its output has been imported.

## Files

- `app/compute-orchestrator.mjs`: creates task manifests, tracks local job states, and routes result imports.
- `app/compute-archive.mjs`: builds job ZIP files and validates imported ZIP results.
- `compute/zero_compute.py`: shared Python inference runner used by both notebooks.
- `notebooks/zero_studio_kaggle.ipynb`: Kaggle notebook; it searches attached inputs for one `zero-studio-job-*.zip`.
- `notebooks/zero_studio_colab.ipynb`: Colab notebook; it asks the user to upload one job ZIP.
- `scripts/build_compute_notebooks.py`: rebuilds notebook files from the shared Python runner.
- `tests/compute-archive.test.mjs` and `tests/compute-orchestrator.test.mjs`: app-side schema, archive, and state tests.

## Compute and model limits

### Kaggle

The account screenshot supplied by the user shows a 30-hour Kaggle GPU quota and a 20-hour TPU quota, both unused at the time of the screenshot. The notebook uses the GPU quota; the TPU quota is not used by these Diffusers pipelines. The screenshot does not identify the actual GPU model or guarantee that the entire quota is available in one session.

Kaggle sessions are time-limited. Outputs must be downloaded or saved as notebook outputs before the session ends. Do not treat a Kaggle Notebook as a 24/7 service.

### Google Colab

The free Colab runtime may provide a GPU, but type, availability, quota and session lifetime vary. The notebook is interactive and downloads the result ZIP at the end. Do not run a remote service, background worker, or unattended distributed job through the free Colab session.

### Z-Anime

The runner downloads the Diffusers subtree from the public model repository, resolves the selected model revision to a commit SHA, chooses BF16 where the GPU supports it and FP16 otherwise, then enables Diffusers model CPU offload. It starts with 512×512 and 20 steps. Higher image sizes or more steps use more resources and should be tested only after the first run succeeds.

### AnimeGen I2V

The runner follows the current ZERO STUDIO Space loading recipe: AnimeGen transformer and transformer_2, Wan 2.2 I2V base VAE/pipeline, the 4-step Wan2.2 Lightning LoRAs, optional FP8 layerwise storage casting on supported GPU architectures, and model CPU offload. It produces the current proof target (49 frames, 16 FPS, approximately 3 seconds).

**Important:** AnimeGen is much heavier than Z-Anime. A Kaggle or Colab GPU may not have sufficient VRAM or compatible hardware. A session can fail during model loading or generation. The notebook records the GPU name, VRAM, PyTorch version, resolved model revisions and execution time. No result is treated as proof until a real MP4 is generated and reviewed.

## Trust and safety boundaries

- The notebook downloads public model weights from Hugging Face. No Hugging Face token, Kaggle API token, Google password, or service credential is needed or embedded.
- Do not paste account keys or passwords into ZERO STUDIO, notebook cells, GitHub files, or chat.
- The user explicitly starts each notebook session; there is no unattended session keep-alive, remote-control tunnel, or hidden job worker.
- No paid API, paid GPU rental, automatic upgrade, credit-based fallback, or billing integration is included.
- If a free session is unavailable or a model does not fit, preserve the job and report the limitation. Do not silently switch models or providers.
- Outputs require visual review before becoming approved production assets.
- Verify model and upstream dependency terms before distributing or commercially using outputs.

## Current verification status

Implemented and checked at source level:
- Kaggle and Colab notebooks are valid notebook JSON and contain the shared Python runner.
- The app has a dedicated compute workspace, job ZIP export, local job history, and result ZIP import.
- Result import is limited to locally created job IDs and validates ZIP structure, allowed MIME types, output path, file size and integrity checks.

Not yet verified:
- A live Z-Anime image generation on the user's Kaggle account.
- A live AnimeGen MP4 generation on Kaggle or Colab.
- Physical Android browser acceptance and storage behavior for a large MP4.
- Actual GPU type, VRAM and remaining session quota on the first run.

The first live test should be one 512×512 Z-Anime image. Attempt AnimeGen only after the notebook's hardware report is known.
