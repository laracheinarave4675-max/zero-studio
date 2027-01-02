import test from "node:test";
import assert from "node:assert/strict";
import {
  createComputeJob,
  upsertComputeJob,
  computeJobStatusLabel
} from "../app/compute-orchestrator.mjs";

test("creates an image job with the selected Z-Anime model and explicit parameters", () => {
  const job = createComputeJob({
    task: "image",
    prompt: "Original anime character sheet",
    negativePrompt: "blurry",
    provider: "colab",
    projectName: "Pilot"
  });
  assert.equal(job.task, "image");
  assert.equal(job.model.id, "SeeSee21/Z-Anime");
  assert.equal(job.parameters.width, 512);
  assert.equal(job.parameters.height, 768);
  assert.equal(job.parameters.steps, 32);
  assert.equal(job.requestedProvider, "colab");
});

test("video jobs require a supported reference image", () => {
  assert.throws(() => createComputeJob({ task: "video", prompt: "A character walks" }), /صورة مرجعية/);
  const reference = new Blob([new Uint8Array([1])], { type: "image/webp" });
  const job = createComputeJob({ task: "video", prompt: "A character walks", referenceFile: reference });
  assert.equal(job.model.id, "aidealab/AnimeGen-I2V");
  assert.equal(job.input.referencePath, "inputs/reference.webp");
});

test("rejects unknown tasks, provider names, and unsupported parameters", () => {
  assert.throws(() => createComputeJob({ task: "text", prompt: "test" }), /مهمة صور أو فيديو/);
  assert.throws(() => createComputeJob({ task: "image", prompt: "test", provider: "other" }), /مزود الحوسبة/);
  assert.throws(() => createComputeJob({ task: "image", prompt: "test", parameters: { width: 1024 } }), /إعدادات Z-Anime/);
  assert.throws(() => createComputeJob({ task: "image", prompt: "test", parameters: { width: 512, height: 1024 } }), /إعدادات Z-Anime/);
  assert.throws(() => createComputeJob({ task: "image", prompt: "test", parameters: { steps: 20 } }), /إعدادات Z-Anime/);
  assert.throws(() => createComputeJob({ task: "image", prompt: "x".repeat(3001) }), /وصفًا صالحًا/);
});

test("job history updates status without duplicating a job", () => {
  const job = createComputeJob({ task: "image", prompt: "A test" });
  const first = upsertComputeJob([], { id: job.id, task: job.task, status: "prepared" });
  const second = upsertComputeJob(first, { id: job.id }, { status: "running_external" });
  assert.equal(second.length, 1);
  assert.equal(second[0].status, "running_external");
  assert.equal(computeJobStatusLabel("imported"), "تم استيراد النتيجة");
});

test("managed ZERO STUDIO gateway is the default compute provider", () => {
  const job = createComputeJob({ task: "image", prompt: "A managed gateway test" });
  assert.equal(job.requestedProvider, "zero-studio-gateway");
});

test("Z-Anime accepts a portrait 512x768 output at 28 or 32 steps", () => {
  const portrait = createComputeJob({
    task: "image",
    prompt: "A calm anime character",
    parameters: { width: 512, height: 768, steps: 28 }
  });
  assert.equal(portrait.parameters.width, 512);
  assert.equal(portrait.parameters.height, 768);
  assert.equal(portrait.parameters.steps, 28);
});

test("managed gateway statuses distinguish queued, running, success and quota exhaustion", () => {
  assert.equal(computeJobStatusLabel("queued"), "في انتظار GPU");
  assert.equal(computeJobStatusLabel("running"), "يجري التنفيذ على GPU");
  assert.equal(computeJobStatusLabel("succeeded"), "اكتمل — راجع النتيجة");
  assert.equal(computeJobStatusLabel("quota_exhausted"), "انتهت حصة GPU المجانية");
});
