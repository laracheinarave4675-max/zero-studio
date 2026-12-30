import test from "node:test";
import assert from "node:assert/strict";
import {
  ANIME_IMAGE_MODEL,
  ANIME_IMAGE_SPACE,
  ANIME_VIDEO_SPACE,
  validateImageFile,
  validateAnimationRequest,
  extractGradioImageOutput,
  extractGradioVideoOutput,
  resolveGradioFileUrl,
  makeProjectManifest
} from "../app/anime-studio-core.mjs";

const image = (overrides = {}) => ({ type: "image/png", size: 1024, name: "ref.png", ...overrides });

test("the selected open image and video model IDs are explicit", () => {
  assert.equal(ANIME_IMAGE_MODEL.id, "SeeSee21/Z-Anime");
  assert.equal(ANIME_IMAGE_SPACE.id, "Laracheina/zero-studio-z-anime-image");
  assert.equal(ANIME_VIDEO_SPACE.id, "Laracheina/zero-studio-anime-video");
  assert.equal(ANIME_VIDEO_SPACE.modelId, "aidealab/AnimeGen-I2V");
  assert.equal(ANIME_VIDEO_SPACE.defaultDurationSeconds, 3);
  assert.equal(ANIME_VIDEO_SPACE.defaultFps, 16);
});

test("image validation accepts PNG/JPEG/WebP inside the size cap", () => {
  assert.deepEqual(validateImageFile(image()), { ok: true });
  assert.equal(validateImageFile(image({ type: "image/jpeg" })).ok, true);
  assert.equal(validateImageFile(image({ type: "image/webp" })).ok, true);
});

test("image validation rejects empty, unsupported and oversized inputs", () => {
  assert.equal(validateImageFile(null).reason, "missing");
  assert.equal(validateImageFile(image({ type: "image/svg+xml" })).reason, "type");
  assert.equal(validateImageFile(image({ size: 13 * 1024 * 1024 })).reason, "size");
});

test("animation requests require a supported image, prompt and explicit public-space consent", () => {
  assert.equal(validateAnimationRequest({ file: image(), prompt: "A gentle blink", consent: true }).ok, true);
  assert.equal(validateAnimationRequest({ file: image(), prompt: " ", consent: true }).reason, "prompt");
  assert.equal(validateAnimationRequest({ file: image(), prompt: "A gentle blink", consent: false }).reason, "consent");
  assert.equal(validateAnimationRequest({ file: image(), prompt: "x".repeat(701), consent: true }).reason, "prompt-size");
});

test("Gradio image outputs are normalized from common Image component shapes", () => {
  assert.deepEqual(extractGradioImageOutput([{ url: "https://example.test/out.webp", orig_name: "out.webp" }, "ok"]), {
    url: "https://example.test/out.webp", name: "out.webp"
  });
  assert.equal(extractGradioImageOutput([{ image: { url: "https://example.test/image.png" } }]).url, "https://example.test/image.png");
  assert.equal(extractGradioImageOutput([]), null);
});

test("Gradio video outputs are normalized from common Video component shapes", () => {
  assert.deepEqual(extractGradioVideoOutput([{ url: "https://example.test/out.mp4", orig_name: "out.mp4" }]), {
    url: "https://example.test/out.mp4", name: "out.mp4"
  });
  assert.equal(extractGradioVideoOutput([{ video: { url: "https://example.test/clip.mp4" } }]).url, "https://example.test/clip.mp4");
  assert.equal(extractGradioVideoOutput([]), null);
});

test("Gradio file URLs stay scoped to the expected Space", () => {
  assert.equal(resolveGradioFileUrl("https://example.test/a.mp4"), "https://example.test/a.mp4");
  assert.equal(resolveGradioFileUrl("/file=/tmp/a.mp4"), "https://laracheina-zero-studio-anime-video.hf.space/file=/tmp/a.mp4");
  assert.equal(resolveGradioFileUrl("/tmp/a.mp4"), "https://laracheina-zero-studio-anime-video.hf.space/file=/tmp/a.mp4");
  assert.equal(resolveGradioFileUrl("/file=/tmp/a.webp", ANIME_IMAGE_SPACE.id), "https://laracheina-zero-studio-z-anime-image.hf.space/file=/tmp/a.webp");
  assert.equal(resolveGradioFileUrl("/tmp/a.mp4", "other/model"), "https://other-model.hf.space/file=/tmp/a.mp4");
  assert.equal(resolveGradioFileUrl("javascript:alert(1)"), "");
});

test("project manifest carries only project metadata and selected model provenance", () => {
  const manifest = makeProjectManifest({
    projectName: "Test Anime",
    characters: [{ id: "c1", name: "Nori" }],
    assets: [{ id: "v1", type: "video" }],
    shots: [{ id: "s1" }]
  }, "2026-12-30T00:00:00.000Z");
  assert.equal(manifest.format, "zero-studio-anime-project");
  assert.equal(manifest.project.name, "Test Anime");
  assert.equal(manifest.models.image.id, "SeeSee21/Z-Anime");
  assert.equal(manifest.models.video.id, "Laracheina/zero-studio-anime-video");
  assert.equal(manifest.exportedAt, "2026-12-30T00:00:00.000Z");
});
