import test from "node:test";
import assert from "node:assert/strict";
import { createZip } from "../app/zip.mjs";
import { createComputeJob, buildComputeJobArchive, importComputeResult } from "../app/compute-orchestrator.mjs";
import { readStoredZip } from "../app/compute-archive.mjs";

async function sha256(data) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, "0")).join("");
}

test("image job archive contains a validated job manifest", async () => {
  const job = createComputeJob({ task: "image", prompt: "An original anime forest scene", provider: "kaggle" });
  const archive = await buildComputeJobArchive(job);
  const entries = await readStoredZip(new Blob([archive]));
  const manifest = JSON.parse(new TextDecoder().decode(entries.get("job.json")));
  assert.equal(manifest.id, job.id);
  assert.equal(manifest.model.id, "SeeSee21/Z-Anime");
  await assert.rejects(importComputeResult(new Blob([archive]), []), /result.json/);
});

test("video job archive includes exactly the supplied reference path", async () => {
  const file = new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" });
  const job = createComputeJob({ task: "video", prompt: "A character waves", referenceFile: file });
  const archive = await buildComputeJobArchive(job, file);
  const entries = await readStoredZip(new Blob([archive]));
  assert.equal(entries.get("inputs/reference.png").length, 3);
  const manifest = JSON.parse(new TextDecoder().decode(entries.get("job.json")));
  assert.equal(manifest.input.referencePath, "inputs/reference.png");
  assert.ok(archive.length > 100);
  assert.equal(job.input.referencePath, "inputs/reference.png");
});

test("result bundle imports only a result matching a known local job and verifies hash", async () => {
  const job = createComputeJob({ task: "image", prompt: "A quiet anime street" });
  const data = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
  const manifest = {
    format: "zero-studio-compute-result",
    version: 1,
    jobId: job.id,
    task: "image",
    model: { id: "SeeSee21/Z-Anime", revision: "deadbeef" },
    prompt: job.prompt,
    output: {
      path: "outputs/generated.png",
      name: "generated.png",
      mimeType: "image/png",
      size: data.length,
      sha256: await sha256(data)
    }
  };
  const archive = createZip([
    { name: "result.json", data: JSON.stringify(manifest) },
    { name: "outputs/generated.png", data }
  ]);
  const result = await importComputeResult(new Blob([archive]), [job]);
  assert.equal(result.manifest.jobId, job.id);
  assert.equal(result.blob.type, "image/png");
  assert.equal(result.blob.size, data.length);
  await assert.rejects(importComputeResult(new Blob([archive]), [{ id: "compute-job-not-this-one" }]), /لا تطابق/);
});

test("result bundle rejects path traversal and corrupt archives", async () => {
  const data = new Uint8Array([1, 2, 3]);
  const manifest = {
    format: "zero-studio-compute-result", version: 1, jobId: "compute-job-12345678", task: "image",
    output: { path: "outputs/../secret.png", mimeType: "image/png", size: data.length }
  };
  const archive = createZip([{ name: "result.json", data: JSON.stringify(manifest) }]);
  await assert.rejects(importComputeResult(new Blob([archive]), []), /بيانات ملف النتيجة/);
  const broken = archive.slice();
  broken[35] ^= 0xff;
  await assert.rejects(importComputeResult(new Blob([broken]), []));
});
