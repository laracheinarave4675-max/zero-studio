export const ANIME_IMAGE_MODEL = Object.freeze({
  id: "SeeSee21/Z-Anime",
  task: "text-to-image",
  license: "Apache-2.0 (as declared by the model card)",
  status: "connected",
  url: "https://huggingface.co/SeeSee21/Z-Anime"
});

export const ANIME_IMAGE_SPACE = Object.freeze({
  id: "Laracheina/zero-studio-z-anime-image",
  url: "https://huggingface.co/spaces/Laracheina/zero-studio-z-anime-image"
});

export const ANIME_VIDEO_SPACE = Object.freeze({
  id: "Laracheina/zero-studio-anime-video",
  modelId: "aidealab/AnimeGen-I2V",
  task: "image-to-video",
  license: "Apache-2.0 (as declared by the model card)",
  url: "https://huggingface.co/spaces/Laracheina/zero-studio-anime-video",
  defaultDurationSeconds: 3,
  defaultFps: 16,
  defaultWidth: 832,
  defaultHeight: 480
});

export const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
export const MAX_PROMPT_LENGTH = 700;
export const ACCEPTED_IMAGE_TYPES = Object.freeze(["image/png", "image/jpeg", "image/webp"]);

export function validateImageFile(file, maxBytes = MAX_IMAGE_BYTES) {
  if (!file || typeof file !== "object") return { ok: false, reason: "missing" };
  if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) return { ok: false, reason: "type" };
  if (!Number.isFinite(file.size) || file.size <= 0 || file.size > maxBytes) return { ok: false, reason: "size" };
  return { ok: true };
}

export function validateAnimationRequest({ file, prompt, consent }) {
  const image = validateImageFile(file);
  if (!image.ok) return image;
  const cleanPrompt = String(prompt ?? "").trim();
  if (!cleanPrompt) return { ok: false, reason: "prompt" };
  if (cleanPrompt.length > MAX_PROMPT_LENGTH) return { ok: false, reason: "prompt-size" };
  if (consent !== true) return { ok: false, reason: "consent" };
  return { ok: true, prompt: cleanPrompt };
}

export function extractGradioImageOutput(data) {
  const first = Array.isArray(data) ? data[0] : data;
  if (typeof first === "string") return { url: first, name: "zero-studio-image.webp" };
  if (!first || typeof first !== "object") return null;
  const candidates = [first, first.image, first.output, first.file].filter(Boolean);
  for (const candidate of candidates) {
    if (typeof candidate === "string") return { url: candidate, name: "zero-studio-image.webp" };
    if (typeof candidate === "object") {
      const url = candidate.url || candidate.path || candidate.name;
      if (typeof url === "string" && url.trim()) {
        return { url: url.trim(), name: String(candidate.orig_name || candidate.name || "zero-studio-image.webp") };
      }
    }
  }
  return null;
}

export function extractGradioVideoOutput(data) {
  const first = Array.isArray(data) ? data[0] : data;
  if (typeof first === "string") return { url: first, name: "animegen-output.mp4" };
  if (!first || typeof first !== "object") return null;
  const candidates = [first, first.video, first.output, first.file].filter(Boolean);
  for (const candidate of candidates) {
    if (typeof candidate === "string") return { url: candidate, name: "animegen-output.mp4" };
    if (typeof candidate === "object") {
      const url = candidate.url || candidate.path || candidate.name;
      if (typeof url === "string" && url.trim()) {
        return {
          url: url.trim(),
          name: String(candidate.orig_name || candidate.name || "animegen-output.mp4")
        };
      }
    }
  }
  return null;
}

export function resolveGradioFileUrl(value, spaceId = ANIME_VIDEO_SPACE.id) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  if (/^https:\/\//i.test(raw)) return raw;
  const host = `https://${spaceId.replace("/", "-").toLowerCase()}.hf.space`;
  if (raw.startsWith("/file=")) return `${host}${raw}`;
  if (raw.startsWith("file=")) return `${host}/${raw}`;
  if (raw.startsWith("/tmp/") || raw.startsWith("tmp/")) return `${host}/file=${raw.startsWith("/") ? raw : `/${raw}`}`;
  return "";
}

export function makeId(prefix = "asset") {
  const random = globalThis.crypto?.randomUUID?.();
  return `${prefix}-${random || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`}`;
}

export function makeProjectManifest(state, exportedAt = new Date().toISOString()) {
  const safe = state && typeof state === "object" ? state : {};
  return {
    format: "zero-studio-anime-project",
    version: 1,
    exportedAt,
    project: {
      name: String(safe.projectName || "مشروع جديد").slice(0, 80),
      characters: Array.isArray(safe.characters) ? safe.characters : [],
      assets: Array.isArray(safe.assets) ? safe.assets : [],
      shots: Array.isArray(safe.shots) ? safe.shots : [],
      computeJobs: Array.isArray(safe.computeJobs) ? safe.computeJobs : []
    },
    models: {
      image: ANIME_IMAGE_MODEL,
      video: ANIME_VIDEO_SPACE
    },
    notes: [
      "This manifest contains project metadata, not embedded media files.",
      "Some public Space output URLs may expire; download approved clips separately.",
      "Generated assets require human review before production approval."
    ]
  };
}
