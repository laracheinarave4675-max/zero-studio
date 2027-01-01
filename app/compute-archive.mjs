import { createZip, crc32 } from "./zip.mjs";

export const COMPUTE_JOB_FORMAT = "zero-studio-compute-job";
export const COMPUTE_RESULT_FORMAT = "zero-studio-compute-result";
export const COMPUTE_ARCHIVE_MAX_BYTES = 220 * 1024 * 1024;
const decoder = new TextDecoder("utf-8", { fatal: true });

function fail(message) { throw new Error(message); }
function validArchivePath(path) {
  return typeof path === "string" && path.length > 0 &&
    !path.startsWith("/") && !path.includes("\\") &&
    !path.split("/").some(part => part === "" || part === "." || part === "..") &&
    !/^[a-z]:/i.test(path);
}
async function toBytes(source) {
  if (source instanceof Uint8Array) return source;
  if (source instanceof ArrayBuffer) return new Uint8Array(source);
  if (source && typeof source.arrayBuffer === "function") return new Uint8Array(await source.arrayBuffer());
  fail("ملف ZIP غير صالح.");
}

export async function createComputeJobArchive(job, referenceFile = null) {
  if (!job || job.format !== COMPUTE_JOB_FORMAT || job.version !== 1 || typeof job.id !== "string") {
    fail("بيان مهمة ZERO COMPUTE غير صالح.");
  }
  const entries = [{ name: "job.json", data: JSON.stringify(job, null, 2) }];
  if (job.task === "video") {
    if (!referenceFile || typeof referenceFile.arrayBuffer !== "function") fail("مهمة تحريك الفيديو تحتاج إلى صورة مرجعية.");
    const mime = String(referenceFile.type || "").toLowerCase();
    const extension = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : mime === "image/jpeg" ? "jpg" : "";
    if (!extension || referenceFile.size <= 0 || referenceFile.size > 12 * 1024 * 1024) {
      fail("الصورة المرجعية يجب أن تكون PNG أو JPG أو WebP وبحجم لا يتجاوز 12MB.");
    }
    const path = "inputs/reference." + extension;
    if (job.input?.referencePath !== path || job.input?.mimeType !== mime) fail("مسار الصورة المرجعية لا يطابق بيان المهمة.");
    entries.push({ name: path, data: new Uint8Array(await referenceFile.arrayBuffer()) });
  } else if (job.task !== "image") {
    fail("نوع مهمة ZERO COMPUTE غير مدعوم.");
  }
  return createZip(entries);
}

export async function readStoredZip(source, { maxBytes = COMPUTE_ARCHIVE_MAX_BYTES, maxEntries = 24 } = {}) {
  const bytes = await toBytes(source);
  if (bytes.length < 22 || bytes.length > maxBytes) fail("حجم ملف ZIP غير صالح أو يتجاوز الحد المسموح.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const read16 = offset => view.getUint16(offset, true);
  const read32 = offset => view.getUint32(offset, true);
  const minOffset = Math.max(0, bytes.length - 65557);
  let endOffset = -1;
  for (let offset = bytes.length - 22; offset >= minOffset; offset--) {
    if (read32(offset) === 0x06054b50) {
      const commentLength = read16(offset + 20);
      if (offset + 22 + commentLength === bytes.length) { endOffset = offset; break; }
    }
  }
  if (endOffset < 0) fail("لم نعثر على نهاية صحيحة لملف ZIP.");
  const disk = read16(endOffset + 4);
  const centralDisk = read16(endOffset + 6);
  const diskEntries = read16(endOffset + 8);
  const totalEntries = read16(endOffset + 10);
  const centralSize = read32(endOffset + 12);
  const centralOffset = read32(endOffset + 16);
  if (disk !== 0 || centralDisk !== 0 || diskEntries !== totalEntries || totalEntries < 1 || totalEntries > maxEntries) {
    fail("ملف ZIP متعدد الأجزاء أو يحتوي على عدد ملفات غير مدعوم.");
  }
  if (centralOffset + centralSize > endOffset) fail("فهرس ZIP خارج حدود الملف.");
  const files = new Map();
  let offset = centralOffset;
  let totalUncompressed = 0;
  for (let index = 0; index < totalEntries; index++) {
    if (offset + 46 > bytes.length || read32(offset) !== 0x02014b50) fail("فهرس ZIP تالف.");
    const flags = read16(offset + 8);
    const method = read16(offset + 10);
    const expectedCrc = read32(offset + 16);
    const compressedSize = read32(offset + 20);
    const uncompressedSize = read32(offset + 24);
    const nameLength = read16(offset + 28);
    const extraLength = read16(offset + 30);
    const commentLength = read16(offset + 32);
    const localOffset = read32(offset + 42);
    const nameStart = offset + 46;
    const nextOffset = nameStart + nameLength + extraLength + commentLength;
    if (nextOffset > bytes.length) fail("اسم ملف داخل ZIP يتجاوز حدود الملف.");
    if (flags & 1) fail("ملفات ZIP المحمية بكلمة مرور غير مدعومة.");
    if (method !== 0) fail("يجب أن تكون ملفات النتائج بصيغة ZIP غير المضغوطة (ZIP_STORED).");
    if (compressedSize !== uncompressedSize) fail("حجم ملف داخل ZIP غير متطابق.");
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));
    if (!validArchivePath(name) || name.endsWith("/") || files.has(name)) fail("اسم ملف غير آمن أو مكرر داخل ZIP.");
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > maxBytes) fail("الحجم الإجمالي لمحتويات ZIP أكبر من الحد المسموح.");
    if (localOffset + 30 > bytes.length || read32(localOffset) !== 0x04034b50) fail("ترويسة ملف ZIP المحلي تالفة.");
    const localFlags = read16(localOffset + 6);
    const localMethod = read16(localOffset + 8);
    const localNameLength = read16(localOffset + 26);
    const localExtraLength = read16(localOffset + 28);
    if ((localFlags & 1) || localMethod !== 0) fail("طريقة تخزين ملف محلي غير مدعومة.");
    const localNameStart = localOffset + 30;
    const localDataStart = localNameStart + localNameLength + localExtraLength;
    const localName = decoder.decode(bytes.subarray(localNameStart, localNameStart + localNameLength));
    const localDataEnd = localDataStart + compressedSize;
    if (localName !== name || localDataEnd > bytes.length) fail("ترويسة الملف المحلي لا تطابق فهرس ZIP.");
    const data = bytes.slice(localDataStart, localDataEnd);
    if (crc32(data) !== expectedCrc) fail("فشل التحقق من سلامة ملف داخل ZIP.");
    files.set(name, data);
    offset = nextOffset;
  }
  if (offset !== centralOffset + centralSize) fail("حجم فهرس ZIP لا يطابق عدد الملفات.");
  return files;
}

async function sha256Hex(bytes) {
  if (!globalThis.crypto?.subtle) return null;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, "0")).join("");
}

export async function readComputeResultBundle(source, { expectedJobIds = [] } = {}) {
  const files = await readStoredZip(source);
  const manifestBytes = files.get("result.json");
  if (!manifestBytes) fail("ملف النتائج لا يحتوي على result.json.");
  let manifest;
  try { manifest = JSON.parse(decoder.decode(manifestBytes)); }
  catch { fail("ملف result.json غير صالح."); }
  if (manifest?.format !== COMPUTE_RESULT_FORMAT || manifest?.version !== 1 ||
      typeof manifest.jobId !== "string" || !["image", "video"].includes(manifest.task)) {
    fail("صيغة حزمة النتائج غير معروفة.");
  }
  if (expectedJobIds.length && !expectedJobIds.includes(manifest.jobId)) {
    fail("هذه النتيجة لا تطابق أي مهمة أنشأها هذا المشروع على هذا الجهاز.");
  }
  const output = manifest.output;
  if (!output || typeof output.path !== "string" || !validArchivePath(output.path) ||
      !output.path.startsWith("outputs/") || typeof output.mimeType !== "string") {
    fail("بيانات ملف النتيجة غير صالحة.");
  }
  const allowedMime = manifest.task === "image" ? ["image/png", "image/jpeg", "image/webp"] : ["video/mp4"];
  if (!allowedMime.includes(output.mimeType)) fail("نوع ملف النتيجة لا يطابق نوع المهمة.");
  const data = files.get(output.path);
  if (!data || !data.length || data.length > 180 * 1024 * 1024) fail("ملف الوسائط الناتج مفقود أو أكبر من الحد المسموح.");
  if (Number.isFinite(output.size) && output.size !== data.length) fail("حجم ملف النتيجة لا يطابق البيان.");
  const actualHash = await sha256Hex(data);
  if (actualHash && output.sha256 && actualHash.toLowerCase() !== String(output.sha256).toLowerCase()) {
    fail("فشل التحقق من بصمة ملف النتيجة.");
  }
  return {
    manifest,
    blob: new Blob([data], { type: output.mimeType }),
    fileName: String(output.name || output.path.split("/").pop()).replace(/[\\/]/g, "").slice(0, 120),
    files
  };
}
