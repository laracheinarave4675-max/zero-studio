# ZERO STUDIO — Managed ZERO COMPUTE Gateway

**Status:** managed in-app gateway implemented on `feat/zero-compute-orchestrator`. Source tests cover task state, private Space access checks and origin protection. A real inference must still be started from the deployed Preview to verify current ZeroGPU availability and returned media.

## Goal

Create image and video tasks inside ZERO STUDIO. The app sends them through its same-origin server API to the project's existing private Hugging Face ZeroGPU Spaces:

- **Image:** `Laracheina/zero-studio-z-anime-image`, running `SeeSee21/Z-Anime`.
- **Video:** `Laracheina/zero-studio-anime-video`, running `aidealab/AnimeGen-I2V` on Wan 2.2 I2V with Wan2.2 Lightning.

The user no longer needs to open Google Colab or Kaggle, upload a notebook, download a job ZIP, or import a result ZIP in the managed workflow.

## Request path

1. ZERO STUDIO checks `GET /api/anime-generation?task=health`.
2. The server uses its private `HF_TOKEN` to verify access to both private Space metadata endpoints. This health check does not invoke a model or reserve a GPU.
3. The user selects image or video, enters the prompt and (for video) attaches a reference image.
4. The browser creates a local job record and posts to the same-origin Vercel API.
5. The server authenticates with its private token and invokes the selected Gradio API using `@gradio/client`.
6. The Space's own Gradio queue and `@spaces.GPU` decorator manage GPU allocation.
7. The API returns the generated image or MP4.
8. ZERO STUDIO validates the response, stores the media in IndexedDB, adds it to the asset library and adds a video shot to the storyboard. Outputs are marked `pending-human-review`.

## Resource and quota limits

- The image and video Spaces are configured for ZeroGPU and currently request `zero-a10g` hardware.
- Space queueing, wake-up, model loading, execution window and GPU availability are controlled by Hugging Face.
- A sleeping Space can be woken by its first request; metadata accessibility does not mean a GPU slot is reserved.
- ZeroGPU has usage quotas that depend on the caller's account and current policy. If the provider reports quota exhaustion, ZERO STUDIO records `quota_exhausted` and stops.
- No paid GPU, paid API, upgrade, billing integration or automatic paid fallback is present.
- This is an in-app gateway to the project's two existing Spaces, not an always-on GPU cluster. The current Vercel API waits for a Gradio request to finish and streams the result; very long calls or interrupted requests may time out at the web-function boundary.

## Security

- `HF_TOKEN` stays in Vercel Preview environment variables. It is never sent to the browser, embedded in the app or included in job files.
- Generation POSTs are restricted to the configured HTTPS app origin and matching Vercel project preview hosts.
- Health checks access only the authenticated Space metadata API; they do not start inference.
- Video reference images are resized/compressed in the browser and limited before being sent to the server.
- If a GPU quota or Space is unavailable, the job is marked accordingly. It is never routed to paid infrastructure.
- Generated files are saved locally in the project asset library and marked for human review.

## Files

- `app/api/anime-generation.js`: server-side Hugging Face authentication, private Space health checks, Gradio dispatch and media streaming.
- `app/anime-studio.js`: in-app dispatch, local job status, media persistence, output preview and history.
- `app/compute-orchestrator.mjs`: model/task validation and managed gateway state labels.
- `app/index.html` and `app/anime-studio.css`: managed compute interface.
- `tests/anime-generation-api.test.mjs`: health/origin/route configuration checks.
- `tests/compute-orchestrator.test.mjs`: job creation and state checks.

## Verification boundary

GitHub Actions can check JavaScript syntax, job-state logic, same-origin guards and mocked private Space health responses. It cannot prove that Hugging Face allocates a GPU, that the Spaces are awake, or that a real image/MP4 has been generated. The first live test should be one 512×512 Z-Anime image from the deployed Preview. Test AnimeGen only after the image path returns and saves a valid result.