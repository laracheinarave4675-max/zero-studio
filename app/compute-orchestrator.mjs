import { makeId } from "./anime-studio-core.mjs";
import { createComputeJobArchive, readComputeResultBundle } from "./compute-archive.mjs";

export const COMPUTE_MODEL_BY_TASK = Object.freeze({
  image: Object.freeze({
    id: "SeeSee21/Z-Anime",
    baseId: "Tongyi-MAI/Z-Image",
    revision: "main",
    task: "text-to-image",
    license: "Apache-2.0 (verify exact upstream terms before external distribution)",
    url: "https://huggingface.co/SeeSee21/Z-Anime"
  }),
  video: Object.freeze({
    id: "aidealab/AnimeGen-I2V",
    baseId: "Wan-AI/Wan2.2-I2V-A14B-Diffusers",
    revision: "main",
    task: "image-to-video",
    auxiliaryModels: ["lightx2v/Wan2.2-Lightning"],
    license: "Apache-2.0 (verify exact upstream terms before external distribution)",
    url: "https://huggingface.co/aidealab/AnimeGen-I2V"
  })
});

export function createComputeJob({
  task,
  prompt,
  negativePrompt = "",
  provider = "zero-studio-gateway",
  projectName = "مشروع جديد",
  referenceFile = null,
  parameters = {}
} = {}) {
  if (!["image", "video"].includes(task)) throw new Error("اختر مهمة صور أو فيديو.");
  if (!["zero-studio-gateway", "kaggle", "colab"].includes(provider)) throw new Error("مزود الحوسبة غير مدعوم.");
  const cleanPrompt = String(prompt ?? "").trim();
  const cleanNegative = String(negativePrompt ?? "").trim();
  const promptLimit = task === "image" ? 3000 : 2000;
  const negativeLimit = task === "image" ? 1500 : 1000;
  if (!cleanPrompt || cleanPrompt.length > promptLimit) throw new Error("اكتب وصفًا صالحًا ضمن الحد المسموح.");
  if (cleanNegative.length > negativeLimit) throw new Error("الوصف السلبي أطول من الحد المسموح.");
  let input = null;
  if (task === "video") {
    if (!referenceFile) throw new Error("اختر صورة مرجعية لمهمة التحريك.");
    const mimeType = String(referenceFile.type || "").toLowerCase();
    const ext = mimeType === "image/png" ? "png" : mimeType === "image/jpeg" ? "jpg" : mimeType === "image/webp" ? "webp" : "";
    if (!ext || !Number.isFinite(referenceFile.size) || referenceFile.size <= 0 || referenceFile.size > 12 * 1024 * 1024) {
      throw new Error("الصورة المرجعية يجب أن تكون PNG أو JPG أو WebP وبحجم لا يتجاوز 12MB.");
    }
    input = { referencePath: "inputs/reference." + ext, mimeType };
  }
  const model = COMPUTE_MODEL_BY_TASK[task];
  const defaults = task === "image"
    ? { width: 832, height: 1216, steps: 32, guidanceScale: 4.0, seed: 42 }
    : { width: 832, height: 480, frames: 49, fps: 16, steps: 4, guidanceScale: 1.0, seed: 42 };
  const merged = { ...defaults, ...parameters };
  if (task === "image") {
    const supportedImageSizes = new Set(["512x768", "832x1216", "1024x1024"]);
    if (!supportedImageSizes.has(`${merged.width}x${merged.height}`) ||
        ![28, 32, 40].includes(merged.steps) ||
        !Number.isFinite(merged.guidanceScale) || merged.guidanceScale < 3 || merged.guidanceScale > 5) {
      throw new Error("إعدادات Z-Anime غير مدعومة.");
    }
  } else if (merged.frames !== 49 || merged.fps !== 16 || merged.steps !== 4) {
    throw new Error("إعدادات AnimeGen لا تطابق إعداد الاختبار الأول.");
  }
  return {
    format: "zero-studio-compute-job",
    version: 1,
    id: makeId("compute-job"),
    createdAt: new Date().toISOString(),
    requestedProvider: provider,
    task,
    model,
    prompt: cleanPrompt,
    negativePrompt: cleanNegative,
    parameters: merged,
    input,
    project: { name: String(projectName || "مشروع جديد").slice(0, 80) }
  };
}

export async function buildComputeJobArchive(job, referenceFile = null) {
  return createComputeJobArchive(job, referenceFile);
}

export async function importComputeResult(source, jobs = []) {
  const ids = jobs.map(job => job.id).filter(Boolean);
  return readComputeResultBundle(source, { expectedJobIds: ids });
}

export function upsertComputeJob(jobs, job, patch = {}) {
  const current = Array.isArray(jobs) ? jobs : [];
  const existingIndex = current.findIndex(item => item.id === job.id);
  const existing = existingIndex >= 0 ? current[existingIndex] : job;
  const updated = { ...existing, ...patch, id: job.id, updatedAt: new Date().toISOString() };
  return [updated, ...current.filter(item => item.id !== job.id)].slice(0, 40);
}

export function computeJobStatusLabel(status) {
  return ({
    prepared: "حزمة المهمة جاهزة",
    queued: "في انتظار GPU",
    running: "يجري التنفيذ على GPU",
    succeeded: "اكتمل — راجع النتيجة",
    quota_exhausted: "انتهت حصة GPU المجانية",
    running_external: "قيد التنفيذ في الدفتر السحابي",
    imported: "تم استيراد النتيجة",
    failed: "تعذر تنفيذ المهمة"
  })[status] || "حالة غير معروفة";
}
