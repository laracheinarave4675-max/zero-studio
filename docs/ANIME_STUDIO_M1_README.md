# ZERO STUDIO — Anime Studio migration patch

This archive begins the transition from the legacy drawing workspace to an AI-assisted anime production studio.

## Included in this patch

- New Arabic RTL, mobile-first ZERO STUDIO workspace.
- Character reference library with local IndexedDB storage.
- Z-Anime image-generation panel with the correct selected model and an explicit disabled state until a free inference endpoint is verified.
- AnimeGen I2V animation panel connected to the public AIdeaLab Hugging Face Space through the official `@gradio/client` browser package.
- Explicit consent before a reference image is sent to the public Space.
- Queue/progress states, video preview, download attempt, local project metadata and JSON manifest export.
- Updated PWA shell cache list.
- Blueprint, M1 milestone report and seven unit tests.

## Important limitations

- The ZIP is a local patch, not a GitHub commit. GitHub writes were rejected by the connected integration with HTTP 403, so the files have not been added to the user's repository.
- The AnimeGen integration is coded but still needs a real browser request test. The public Space may queue, throttle, require Hugging Face session eligibility, or become unavailable.
- Z-Anime is selected but not connected. No trustworthy free public inference endpoint for this exact checkpoint was confirmed. Its button stays disabled rather than silently substituting FLUX or a paid provider.
- No live Vercel deployment or Android test has been performed.
- Legacy vector files are not deleted in this first migration patch. The replacement entry point does not import the legacy drawing engine. Delete vector-only modules only after the preview and Android acceptance checks pass.
- Video editing, multi-shot composition, audio, FFmpeg processing and final film export remain later milestones.

## Apply target

Repository: `laracheinarave4675-max/zero-studio`  
Base branch: `feat/digital-artist-engine`  
Base commit inspected: `87f69cfa466de0c94619092a6ae288032e5ba439`

See `INSTALL_PATCH.md` and `docs/IMPLEMENTATION_MILESTONE_M1.md` before applying.

## Local verification

```bash
node --test tests/anime-studio-core.test.mjs
node --check app/anime-studio.js
node --check app/anime-studio-core.mjs
```
