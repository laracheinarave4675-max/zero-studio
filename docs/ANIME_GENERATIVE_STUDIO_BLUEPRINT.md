# ZERO STUDIO — Generative Anime Studio Blueprint

**Governing direction:** user-approved on 2026-12-30  
**Status:** architecture approved; first-proof model candidates selected; no new model is connected to the application yet.

This document is the durable product blueprint. It supersedes earlier vector-first, hand-drawn, and hybrid-brush instructions wherever they conflict with the direction below.

## 1. Product goal

Turn ZERO STUDIO into an Android-first anime production studio. The studio should create anime artwork with open-weight image models, animate approved artwork with an open-weight video model, preserve character identity across shots, organize production assets, and assemble the final video.

The user controls and reviews production from an Android phone. Heavy model inference must run on a remote GPU service or another genuinely supported inference runtime; Vercel is for the web application and lightweight API coordination, not for running diffusion models.

## 2. Definitive art-production direction

The vector drawing workflow is retired and must not remain a user-facing production path.

Remove from the active application during migration:
- SVG pen/path drawing, geometric shape drawing, editable path nodes and path operations.
- Vector character construction, vector character rigs and vector model-sheet authoring.
- Text-to-SVG and AI-generated vector-path proposals.
- Vector in-between generation and vector-frame animation authoring.
- Procedural SVG scene/background construction as a substitute for anime artwork.
- The old drawing-canvas-first workspace and its tool palette.

Do not add new features to the retired vector workflow.

The replacement is model-generated raster artwork and model-generated video. The new studio may retain image-based capabilities that serve production rather than drawing: raster asset storage, reference images, crop/resize, masks, segmentation, compositing, layer transforms, a shot timeline, and final video export. These are not a return to vector drawing.

**Safe migration rule:** do not delete the old application entry point or shared source files until the replacement application is wired, built, and smoke-tested. Implement the new studio in isolated modules, switch the active entry point, verify no drawing/vector tools remain reachable, then delete vector-only modules, tests, styles, and imports. The final active application must not load the legacy drawing engine. Git history preserves the old implementation; it is not a feature of the new studio.

## 3. First model stack

These are the selected first-proof candidates, not a claim that production inference is already available.

### Image generation — Z-Anime

- Model: `SeeSee21/Z-Anime`
- Model page: https://huggingface.co/SeeSee21/Z-Anime
- Task: text-to-image anime illustration.
- Base model: `Tongyi-MAI/Z-Image`
- The model card declares Apache-2.0 and describes Base, Distill-8-Step, Distill-4-Step, FP8 and GGUF variants.
- Initial proof: generate one approved character model sheet, character-expression variations, and one cinematic background using the same art-direction brief.
- The model card's 8GB VRAM statement and community-provided variants are claims to verify on the exact selected checkpoint; do not treat them as a tested ZERO STUDIO result.

### Image-to-video animation — AnimeGen I2V

- Model: `aidealab/AnimeGen-I2V`
- Model page: https://huggingface.co/aidealab/AnimeGen-I2V
- Task: anime-specialized image-to-video.
- Base model: `Wan-AI/Wan2.2-I2V-A14B`
- The model card declares Apache-2.0 and provides a Diffusers pipeline example, including a short MP4 output at 16 FPS. Its authors recommend an RTX 4090 or higher for local inference.
- Initial proof: animate one approved character still with a simple action, then test a beginning/end reference pair for a controlled action.
- Known risks to explicitly review: identity drift, temporal flicker, face/eye changes, hands, costume details, complex interactions, and motion stability.

### Supporting model — Wan 2.2 TI2V-5B

- Model: `Wan-AI/Wan2.2-TI2V-5B`
- Model page: https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B
- Apache-2.0 open weights; supports text-to-video and image-to-video. The upstream model card documents 720p at 24 FPS and recommends at least 24GB VRAM for its single-GPU example.
- Keep as a general-purpose comparison/technical alternative for experiments. It is not the first anime-specialist animation choice.

Do not change a selected model, checkpoint, revision, quantization, or license without recording it here and updating the model evaluation record.

## 4. Production departments and workflow

### A. Character Studio
1. Generate a character concept and full model sheet using Z-Anime.
2. Produce front, side, back, three-quarter views, facial expressions, poses, costume details, and palette references.
3. Review every sheet and approve one canonical identity set.
4. Save the approved references in a project Character Bible with model ID/revision, prompt, seed, generation settings, creation date, source file, and approval state.
5. Use approved identity references in every later generation request. A text prompt alone is not a sufficient identity reference.
6. Consider a character-specific LoRA only after the base workflow has been proven and a rights-cleared dataset plus a genuinely free training/runtime path exist.

### B. Anime Image Studio
1. Generate characters, props, and backgrounds as separate assets where practical.
2. Offer style presets, aspect ratio, resolution, prompt refinement, seed, negative prompt (where supported), and reference roles.
3. Preserve original generated files and metadata. Never overwrite an approved original with an edit.
4. Require explicit approval before an image becomes a canonical project asset.
5. Support image editing and masks only through tested raster workflows; do not turn the feature into an SVG authoring tool.

### C. Animation Studio
1. Create a shot brief with the approved character reference, scene context, starting image, action, camera direction, duration, and optional end reference.
2. Submit the shot to AnimeGen I2V through a provider adapter.
3. Store each returned video as a versioned clip, never as an untracked temporary preview.
4. Review the clip frame-by-frame or through contact sheets for identity, anatomy, flicker, motion, composition, and continuity.
5. Retry or revise with explicit changes. Preserve the prior version and the reason for rejection.
6. Track native model FPS separately from final delivery FPS. Do not claim frame interpolation or transcoding creates newly authored animation drawings.

### D. Production and Finishing Studio
- Organize scenes, shots, generated images, approved clips, audio, and project versions.
- Provide a timeline for arranging clips, trimming, transitions, camera/composite layers, subtitles, dialogue, sound effects, and rights-cleared music.
- Use FFmpeg or a tested equivalent for MP4 assembly and export.
- Track audio and image/video rights and provenance for every external model or asset.
- Keep an export manifest with resolution, frame rate, codec, duration, model provenance, and warnings.

## 5. Runtime architecture

Separate the web studio from model execution:

1. **Web app (Vercel):** mobile-first Arabic RTL interface, project management, prompt forms, asset review, shot timeline, and job status.
2. **Application API:** validates requests, authenticates the user, applies quota limits, records jobs and metadata, and issues signed upload/download links.
3. **Job queue:** durable queued/running/succeeded/failed/cancelled/quota-exhausted states, retries, checkpoints and idempotency.
4. **Image worker:** loads the selected Z-Anime checkpoint and creates image assets.
5. **Video worker:** loads AnimeGen I2V and creates video clips from approved image references.
6. **Object storage:** keeps source images, reference sheets, video clips, thumbnails, audio and project manifests.

Keep the image and video providers behind replaceable adapters. Never expose model-host credentials or private service tokens in browser code, HTML, Git, public logs, or generated files. Vercel serverless functions must not be treated as GPU workers.

## 6. Zero-budget and open-source rules

The project remains free-first with a hard $0 operating target unless the user explicitly changes that constraint.

- Open weights and an open license do **not** mean hosted GPU inference is free.
- No paid API, paid inference credits, subscription, GPU rental, paid hosting, required payment card, paid trial, or automatic paid fallback.
- Free public GPU quotas may be used for small, controlled proofs only when their current terms and API access permit it.
- Do not claim unlimited free generation. If no usable free GPU capacity is available, keep jobs queued/disabled and report the limitation; do not silently change providers or charge money.
- Verify model license, upstream/base-model license, selected checkpoint/revision, redistribution conditions, commercial-use permission, privacy, data retention, and provider API rules before enabling generation.
- Store model and asset provenance for every generated output.

## 7. Milestones and acceptance gates

### M0 — Direction and documentation
- [x] Record the generative anime studio direction and selected first-proof model candidates.
- [x] Record the retirement of vector drawing as the active production path.
- [ ] Reconcile the repository's old governing documents with this blueprint.

### M1 — App migration and new studio shell
- [ ] Create a new image/video-first workspace, mobile-first and Arabic RTL.
- [ ] Remove the SVG/vector drawing workspace from the active navigation and entry point.
- [ ] Keep only useful raster asset review, project management, and production timeline capabilities.
- [ ] Confirm the app loads without importing the legacy vector engine.
- [ ] Smoke-test the new workspace at narrow Android viewport sizes.

### M2 — Z-Anime image proof
- [ ] Verify exact checkpoint revision, Apache-2.0 license and base-model terms.
- [ ] Verify free inference access and GPU requirements; do not assume the model card's memory claim.
- [ ] Generate one character sheet, expressions/angles, and one background using one fixed evaluation brief.
- [ ] Visually review and record quality, identity consistency, latency, memory and quota.
- [ ] Approve the model only after the actual outputs pass review.

### M3 — AnimeGen motion proof
- [ ] Verify exact AnimeGen revision, Apache-2.0 license and Wan2.2 base terms.
- [ ] Verify a legitimate $0 inference route before making an API integration.
- [ ] Generate one short action clip from the approved character image.
- [ ] Test a start/end reference pair.
- [ ] Review the full clip for flicker, identity drift, anatomy and motion quality.
- [ ] Record true output FPS, resolution, duration, generation time, memory and quota.

### M4 — Character continuity and scene assets
- [ ] Implement Character Bible and canonical reference sets.
- [ ] Add reference roles (identity, pose, continuity, scene).
- [ ] Add approval/version history and asset provenance.
- [ ] Add tested raster masks, segmentation and scene composition where useful.
- [ ] Add manual and automated continuity review; automated scores remain advisory until validated.

### M5 — Clip editing and finishing
- [ ] Build shot/scene organization and a clip timeline.
- [ ] Implement trim, ordering, transitions, image overlays and basic compositing.
- [ ] Add audio tracks and rights-aware asset management.
- [ ] Export a short MP4 and verify it on Android.

### M6 — Legacy vector removal
- [ ] Trace all imports from `app/index.html`, `app/app.js`, styles, API routes, workflows and tests.
- [ ] After M1–M5 replacement gates pass, delete vector-only UI, SVG path engines, vector character/rig modules, vector generation adapters, path-based animation code, obsolete fixtures, and vector-only tests.
- [ ] Remove obsolete CI workflows and documentation that assume vector drawing is the production goal; retain only a concise historical note where necessary.
- [ ] Run a full repository search for `SVG`, `<svg`, `path`, `drawingCanvas`, vector pen, and vector character modules; classify remaining matches and remove all active vector-drawing dependencies.
- [ ] Confirm the active app has no route, button, import, or runtime dependency for vector drawing.

### M7 — End-to-end production proof
- [ ] Create one short original anime sequence with approved character identity and multiple shots.
- [ ] Assemble generated clips, backgrounds, audio and titles.
- [ ] Export MP4 and review at full resolution and on Android.
- [ ] Record all limitations, quotas, rights and reproducibility metadata.

A milestone is complete only when its observable acceptance checks pass. Code tests alone do not prove anime quality, model access, free compute, visual continuity, or real-device behavior.

## 8. Current truth / not yet done

At the time this blueprint is recorded:
- Z-Anime and AnimeGen I2V have been researched and selected for the first controlled proof.
- The repository still contains the older vector/raster drawing workspace.
- No new Z-Anime or AnimeGen inference adapter has been connected to the application.
- No model has been run from ZERO STUDIO and no generated result has been visually approved.
- No free, reliable GPU backend has been confirmed for production.
- No application UI has been migrated, no legacy files have been deleted, and no deployment has been made.

This file is the project source of truth until a newer user-approved decision replaces it.


## 8. ZERO COMPUTE execution strategy — 2027-01-01

The selected Z-Anime and AnimeGen models remain the target production models. A limited free compute budget must not trigger automatic model substitution.

The first supported free execution path is a user-operated notebook workflow:
- Kaggle GPU Notebook, using the user's account quota.
- Google Colab GPU Notebook, as an additional interactive resource when a GPU is available.
- Both notebooks consume the same `zero-studio-compute-job` ZIP format and return the same `zero-studio-compute-result` ZIP format.
- The app-side ZERO COMPUTE Orchestrator stores local job IDs, exports prompts/settings/reference images, validates returned manifests, and imports resulting PNG/MP4 files into the local asset library.

These notebook runtimes are temporary and must not be treated as always-on remote workers. The app does not control, keep alive, or bypass notebook sessions. Kaggle's GPU and TPU quotas are distinct; the current model runner uses GPU, not TPU. Colab free resource limits are variable. No provider secret or account credential is embedded in the app or notebooks, and no paid fallback is allowed.

The initial acceptance order is:
1. Z-Anime 512×512 image generation on Kaggle; record GPU type, VRAM, runtime and visual quality.
2. Result ZIP download and import into ZERO STUDIO on Android.
3. AnimeGen I2V only after the actual GPU type/VRAM is known; an insufficient GPU must produce a clear failure, not an automatic model downgrade.
4. Repeat the same proof on Colab if a suitable free GPU is allocated.

This is an implemented task-transfer prototype, not yet evidence of successful end-to-end image or video inference. See [ZERO COMPUTE ORCHESTRATOR](ZERO_COMPUTE_ORCHESTRATOR.md).
