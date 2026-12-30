# ZERO STUDIO — Migration implementation M1

**Prepared:** 2026-12-30  
**Base branch intended:** `feat/digital-artist-engine`  
**Status:** local migration patch prepared; automated core tests pass; not pushed to GitHub and not deployed.

## What this patch changes

- Replaces `app/index.html` with an Arabic RTL, mobile-first anime production workspace.
- Replaces the PWA shell with a cache list for the new studio only.
- Adds `app/anime-studio.css` and `app/anime-studio.js`.
- Adds `app/anime-studio-core.mjs` with input validation, Gradio output normalization, model metadata and project manifest helpers.
- Adds local IndexedDB storage for character-reference files.
- Adds a real browser-side Gradio client integration for the public AIdeaLab AnimeGen I2V Space.
- Adds project metadata export to JSON.
- Adds regression tests for the new core helpers.

## Real provider behavior discovered

The public Space `aidealab/AnimeGen-I2V` currently exposes a Gradio function named `generate_video`, taking an input image, prompt and negative prompt. Its current source is configured for a short 3-second clip, 832×480-class input sizing and 16 FPS output. The app uses the official `@gradio/client` browser client pinned to 2.9.0 so ZeroGPU request headers and queue handling are delegated to the supported client implementation.

The shared public Space is not a dedicated service. It may queue, throttle, change, or become unavailable. Image uploads are sent to the public Space only after an explicit consent checkbox is checked. The studio does not call a paid fallback.

## Z-Anime image generation status

`SeeSee21/Z-Anime` is selected as the first image model, but this patch does not pretend there is a ready-to-call Z-Anime Space. No reliable public Space/API for this exact checkpoint was confirmed. The image-generation button is therefore intentionally disabled until a legitimate free inference host is established and tested.

## Local checks completed

- `node --test tests/anime-studio-core.test.mjs`: 7 tests passed, 0 failed.
- `node --check app/anime-studio.js`: passed.
- `node --check app/anime-studio-core.mjs`: passed.
- Static HTML audit: 53 unique IDs, no duplicate IDs; all 41 static JavaScript ID lookups exist in the HTML.
- These are unit and static checks only; they do not prove browser rendering, remote GPU access, or Android behavior.

## What is not done yet

- No GitHub write succeeded because the connected GitHub integration returned 403 `Resource not accessible by integration` on branch and contents writes.
- No Vercel deployment was created.
- No live AnimeGen API request was executed from a real browser during this patch preparation.
- No Z-Anime GPU inference was executed.
- No vector modules were deleted. The active app entry point is switched by this patch, but legacy source stays in Git until the new studio passes browser/device acceptance tests. This prevents breaking the rollback path.
- No professional MP4 editor, audio workflow, video stitching pipeline, or FFmpeg worker is implemented yet.

## How to apply

Apply the files in this archive to the `app/` directory and documentation to `docs/` on a new branch based on `feat/digital-artist-engine`. Run the Node tests in `tests/`. Then build a Vercel preview and test the new app on Android before removing legacy vector files.

## Acceptance checklist

- [ ] Apply patch on an isolated branch.
- [ ] GitHub Actions / Node tests pass.
- [ ] Load the preview on Android and verify all six navigation sections.
- [ ] Add a local character reference and confirm it remains after refresh.
- [ ] Verify the AnimeGen Space API connection, queue state, returned clip, and download.
- [ ] Confirm the public-upload consent is required and no paid fallback exists.
- [ ] Verify Z-Anime is clearly marked unavailable until its GPU host works.
- [ ] Only after all checks pass, remove vector drawing UI and vector-only source modules/tests/styles.

A visually polished UI is not evidence that a model is connected. A queued public Space request is not evidence of stable production compute.
