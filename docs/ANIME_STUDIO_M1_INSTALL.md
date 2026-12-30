# ZERO STUDIO — apply the Anime Studio migration patch

This is an overlay patch for the existing private repository `laracheinarave4675-max/zero-studio`, intended for branch `feat/digital-artist-engine`.

## Copy these files into the repository

- `app/index.html` (replace)
- `app/sw.js` (replace)
- `app/manifest.webmanifest` (replace)
- `app/anime-studio.css` (new)
- `app/anime-studio.js` (new)
- `app/anime-studio-core.mjs` (new)
- `docs/ANIME_GENERATIVE_STUDIO_BLUEPRINT.md` (new or replace)
- `docs/IMPLEMENTATION_MILESTONE_M1.md` (new)
- `tests/anime-studio-core.test.mjs` (new)

Do not delete `app/app.js` or any existing vector modules in this migration patch. The new `index.html` no longer imports them. They remain in Git history and in the worktree only as a rollback path until the replacement has passed browser and Android checks.

## Test

From the repository root:

```bash
node --test tests/anime-studio-core.test.mjs
node --check app/anime-studio.js
node --check app/anime-studio-core.mjs
```

## Deployment

Push the patch to an isolated feature branch and create a Vercel preview. Do not merge or deploy to production until the Android checks and the real AnimeGen connection test pass.

The video-generation panel calls the public `aidealab/AnimeGen-I2V` Space using the official browser Gradio client. It asks for explicit consent before uploading an image. The image-generation panel stays disabled until a verified free Z-Anime inference host is added.
