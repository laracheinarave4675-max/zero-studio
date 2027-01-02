import {
  ANIME_IMAGE_MODEL,
  ANIME_IMAGE_SPACE,
  ANIME_VIDEO_SPACE,
  validateAnimationRequest,
  makeId,
  makeProjectManifest
} from "./anime-studio-core.mjs";
import {
  createComputeJob,
  upsertComputeJob,
  computeJobStatusLabel
} from "./compute-orchestrator.mjs";

const $ = id => document.getElementById(id);
const DB_NAME = "zero-studio-anime-library";
const DB_VERSION = 1;
const ASSET_STORE = "assets";
const META_KEY = "zero-studio-anime-project-v1";
const GENERATION_API = "./api/anime-generation";

let state = {
  projectName: "مشروع جديد",
  characters: [],
  assets: [],
  shots: [],
  computeJobs: []
};
let dbPromise;
let characterFile = null;
let animationFile = null;
let currentVideo = null;
let currentImage = null;
let activeSubmission = null;
let activeImageSubmission = null;
let activeComputeSubmission = null;
let computeResultObjectUrl = null;
let computeGatewayEngines = { image: false, video: false };
let computeQuotaInfo = null;
let toastTimer;

function openDatabase() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("هذا المتصفح لا يدعم حفظ الملفات محليًا."));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(ASSET_STORE)) database.createObjectStore(ASSET_STORE, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("تعذر فتح مكتبة الأصول المحلية."));
  });
  return dbPromise;
}

async function dbRequest(mode, callback) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(ASSET_STORE, mode);
    const store = transaction.objectStore(ASSET_STORE);
    let request;
    try { request = callback(store); }
    catch (error) { reject(error); return; }
    if (request) {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("تعذر تنفيذ عملية مكتبة الأصول."));
    } else {
      transaction.oncomplete = () => resolve(true);
      transaction.onerror = () => reject(transaction.error || new Error("فشلت عملية حفظ الأصول."));
      transaction.onabort = () => reject(transaction.error || new Error("تم إلغاء عملية حفظ الأصول."));
    }
  });
}

const saveBlob = record => dbRequest("readwrite", store => store.put(record));
const readBlob = id => dbRequest("readonly", store => store.get(id));
const readAllBlobs = () => dbRequest("readonly", store => store.getAll());
const removeBlob = id => dbRequest("readwrite", store => store.delete(id));

function persistState() {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(state));
    $("saveIndicator").textContent = "محفوظ محليًا";
  } catch {
    $("saveIndicator").textContent = "تعذر حفظ البيانات";
  }
  updateCounters();
}

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(META_KEY) || "null");
    if (saved && typeof saved === "object") {
      state = {
        projectName: typeof saved.projectName === "string" ? saved.projectName : "مشروع جديد",
        characters: Array.isArray(saved.characters) ? saved.characters : [],
        assets: Array.isArray(saved.assets) ? saved.assets : [],
        shots: Array.isArray(saved.shots) ? saved.shots : [],
        computeJobs: Array.isArray(saved.computeJobs) ? saved.computeJobs : []
      };
    }
  } catch { /* keep a clean project if local metadata is corrupt */ }
  $("projectNameInput").value = state.projectName;
  $("projectTitleTop").textContent = state.projectName;
  $("productionProjectName").textContent = state.projectName;
}

function showToast(message, duration = 3200) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), duration);
}

function setPanel(panel) {
  const target = document.querySelector(`[data-view="${panel}"]`);
  if (!target) return;
  document.querySelectorAll(".panel-view").forEach(item => item.classList.toggle("active", item === target));
  document.querySelectorAll(".nav-item").forEach(item => item.classList.toggle("active", item.dataset.panel === panel));
  history.replaceState(null, "", `#${panel}`);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function updateCounters() {
  const characters = state.characters.length;
  const assets = state.assets.length;
  const shots = state.shots.length;
  $("characterCountNav").textContent = characters;
  $("assetCountNav").textContent = assets;
  $("shotCountNav").textContent = shots;
  $("overviewCharacterCount").textContent = characters;
  $("overviewAssetCount").textContent = assets;
  $("overviewShotCount").textContent = shots;
  $("characterCount").textContent = characters;
  $("productionShotCount").textContent = shots;
  $("productionClipCount").textContent = state.assets.filter(asset => asset.type === "video").length;
  $("libraryAssetCount").textContent = `${assets} عنصر`;
}

function safeText(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}

function makeImageUrl(blob) {
  return URL.createObjectURL(blob);
}

async function renderCharacters() {
  const root = $("characterList");
  const saved = state.characters;
  if (!saved.length) {
    root.className = "empty-state";
    root.innerHTML = '<div class="empty-icon">◉</div><strong>لا توجد شخصيات بعد</strong><p>أضف صورة مرجعية ووصفًا حتى تبدأ مكتبة هويات الأنمي.</p>';
    return;
  }
  root.className = "character-list";
  root.replaceChildren();
  for (const character of saved) {
    const row = document.createElement("div");
    row.className = "character-row";
    const image = await readBlob(character.referenceAssetId).catch(() => null);
    const thumb = document.createElement("img");
    thumb.className = "character-thumb";
    thumb.alt = `مرجع ${character.name}`;
    if (image?.blob) thumb.src = makeImageUrl(image.blob);
    else thumb.src = "";
    const details = document.createElement("div");
    details.className = "character-meta";
    details.innerHTML = `<strong>${safeText(character.name)}</strong><small>${safeText(character.description || "لا يوجد وصف إضافي")}</small><small>مرجع محلي · ${safeText(character.createdAt.slice(0, 10))}</small>`;
    const actions = document.createElement("div");
    actions.className = "row-actions";
    const use = document.createElement("button");
    use.className = "small-button";
    use.type = "button";
    use.textContent = "استخدام للتحريك";
    use.addEventListener("click", async () => {
      const record = await readBlob(character.referenceAssetId);
      if (!record?.blob) return showToast("تعذر العثور على ملف المرجع المحلي.");
      setAnimationFile(new File([record.blob], `${character.name}-reference.${extensionFor(record.blob.type)}`, { type: record.blob.type }));
      $("animationPrompt").focus();
      setPanel("animation");
    });
    const remove = document.createElement("button");
    remove.className = "small-button";
    remove.type = "button";
    remove.textContent = "حذف";
    remove.addEventListener("click", () => deleteCharacter(character.id));
    actions.append(use, remove);
    row.append(thumb, details, actions);
    root.append(row);
  }
}

async function deleteCharacter(id) {
  const character = state.characters.find(item => item.id === id);
  if (!character) return;
  state.characters = state.characters.filter(item => item.id !== id);
  await removeBlob(character.referenceAssetId).catch(() => {});
  persistState();
  await renderCharacters();
  showToast("تم حذف مرجع الشخصية من هذه المكتبة.");
}

function extensionFor(type) {
  if (type === "image/png") return "png";
  if (type === "image/webp") return "webp";
  if (type === "video/mp4") return "mp4";
  return "jpg";
}

function setCharacterFile(file) {
  characterFile = file || null;
  const preview = $("characterReferencePreview");
  preview.replaceChildren();
  if (!characterFile) {
    preview.hidden = true;
    return;
  }
  const image = document.createElement("img");
  image.src = makeImageUrl(characterFile);
  image.alt = "معاينة المرجع";
  preview.append(image);
  preview.hidden = false;
}

function setAnimationFile(file) {
  animationFile = file || null;
  const preview = $("animationImagePreview");
  preview.replaceChildren();
  if (!animationFile) {
    preview.hidden = true;
    $("generateAnimationButton").disabled = true;
    return;
  }
  const image = document.createElement("img");
  image.src = makeImageUrl(animationFile);
  image.alt = "الصورة التي ستُستخدم كبداية للتحريك";
  preview.append(image);
  preview.hidden = false;
  updateAnimationButton();
}

function updateImageButton() {
  const prompt = $("imagePrompt")?.value.trim() || "";
  $("generateImageButton").disabled = !prompt || prompt.length > 3000 ||
    Boolean(activeSubmission || activeImageSubmission);
}

function updateAnimationButton() {
  const valid = validateAnimationRequest({
    file: animationFile,
    prompt: $("animationPrompt").value,
    consent: $("spaceConsent").checked
  });
  $("generateAnimationButton").disabled = !valid.ok ||
    Boolean(activeSubmission || activeImageSubmission);
}

function setAnimationStatus(label, type = "planned") {
  const pill = $("animationStatusPill");
  pill.textContent = label;
  pill.className = `status-pill ${type}`;
}

function showProgress(label, queuePosition = "", width = 18) {
  $("generationProgress").hidden = false;
  $("generationStatus").textContent = label;
  $("generationQueuePosition").textContent = queuePosition;
  $("generationProgressBar").style.width = `${Math.max(7, Math.min(100, width))}%`;
}

function hideProgress() {
  $("generationProgress").hidden = true;
  $("generationProgressBar").style.width = "0%";
}

async function renderVideoResult(videoInfo, prompt, inputName) {
  const output = $("videoOutput");
  const video = document.createElement("video");
  video.controls = true;
  video.playsInline = true;
  video.preload = "metadata";
  video.src = videoInfo.url;
  output.replaceChildren(video);
  currentVideo = { ...videoInfo, prompt, inputName, createdAt: new Date().toISOString() };
  $("videoActions").hidden = false;
  setAnimationStatus("اكتمل التوليد", "ready");
  hideProgress();
}

function setImageStatus(label, type = "pending") {
  const pill = $("imageStatusPill");
  pill.textContent = label;
  pill.className = `status-pill ${type}`;
}

function showImageProgress(label, queuePosition = "", width = 18) {
  $("imageGenerationProgress").hidden = false;
  $("imageGenerationStatus").textContent = label;
  $("imageGenerationQueue").textContent = queuePosition;
  $("imageGenerationProgressBar").style.width = `${Math.max(7, Math.min(100, width))}%`;
}

function hideImageProgress() {
  $("imageGenerationProgress").hidden = true;
  $("imageGenerationProgressBar").style.width = "0%";
}

function renderImageResult(imageInfo, prompt, report = "") {
  const output = $("imageOutput");
  const image = document.createElement("img");
  image.className = "generated-image-result";
  image.alt = "الصورة التي ولّدها محرك Z-Anime";
  image.loading = "eager";
  image.src = imageInfo.url;
  output.className = "image-output-placeholder image-result-view";
  output.replaceChildren(image);
  currentImage = { ...imageInfo, prompt, createdAt: new Date().toISOString() };
  $("imageResultReport").textContent = report || "اكتمل التوليد. راجع الصورة قبل اعتمادها.";
  $("imageActions").hidden = false;
  setImageStatus("اكتمل التوليد", "ready");
  hideImageProgress();
}

async function fetchCurrentImageBlob() {
  if (!currentImage?.blob) throw new Error("لا توجد صورة ناتجة لحفظها أو تنزيلها.");
  if (!currentImage.blob.type.startsWith("image/") || !currentImage.blob.size ||
      currentImage.blob.size > 20 * 1024 * 1024) {
    throw new Error("ملف الصورة الناتجة غير صالح أو أكبر من 20MB.");
  }
  return currentImage.blob;
}

async function saveCurrentImage() {
  if (!currentImage) return showToast("لا توجد صورة لحفظها.");
  try {
    const blob = await fetchCurrentImageBlob();
    const fileId = makeId("image-file");
    await saveBlob({
      id: fileId,
      blob,
      name: currentImage.name || "zero-studio-image.webp",
      type: blob.type,
      createdAt: currentImage.createdAt
    });
    state.assets.unshift({
      id: makeId("anime-image"),
      fileId,
      type: "image",
      name: `صورة ${state.assets.filter(asset => asset.type === "image").length + 1}`,
      source: ANIME_IMAGE_SPACE.id,
      model: ANIME_IMAGE_MODEL.id,
      prompt: currentImage.prompt,
      createdAt: currentImage.createdAt,
      persistence: "local-indexeddb"
    });
    persistState();
    await renderAssets();
    showToast("حُفظت الصورة في مكتبة الأصول المحلية.");
  } catch (error) {
    showToast(String(error?.message || error), 5200);
  }
}

async function downloadCurrentImage() {
  if (!currentImage) return showToast("لا توجد صورة لتنزيلها.");
  try {
    const blob = await fetchCurrentImageBlob();
    const localUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = localUrl;
    anchor.download = currentImage.name || "zero-studio-anime-image.webp";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(localUrl), 60000);
  } catch (error) {
    showToast(String(error?.message || error), 5200);
  }
}

async function parseApiError(response) {
  let payload = {};
  try { payload = await response.json(); } catch {}
  const error = new Error(payload.message || "تعذر الاتصال بمحرك ZERO STUDIO.");
  error.code = payload.error || "generation_request_failed";
  error.status = response.status;
  return error;
}

function isQuotaError(error) {
  return error?.status === 429 || error?.code === "zerogpu_quota_unavailable" ||
    /quota exceeded|free zerogpu quota|gpu quota/i.test(String(error?.message || error));
}

function isServerSetupError(error) {
  return error?.code === "server_secret_missing" ||
    error?.code === "hf_token_invalid" ||
    error?.status === 503;
}

function parseImageDimensions(value) {
  const match = /^(512x768|832x1216|1024x1024)$/.exec(String(value || ""));
  if (!match) throw new Error("اختر إحدى دقات Z-Anime المعتمدة.");
  const [width, height] = match[1].split("x").map(Number);
  return { width, height };
}

async function runImageGeneration() {
  const prompt = $("imagePrompt").value.trim();
  if (!prompt) return showToast("اكتب وصف الصورة أولاً.");
  if (prompt.length > 3000) return showToast("وصف الصورة أطول من الحد المسموح.");
  if (activeSubmission || activeImageSubmission) return showToast("هناك طلب توليد آخر قيد التنفيذ.");

  currentImage = null;
  $("imageActions").hidden = true;
  $("imageOutput").className = "image-output-placeholder";
  $("imageOutput").innerHTML = '<div class="placeholder-sigil">…</div><strong>نجهّز طلب التوليد</strong><p>المصادقة تتم تلقائياً عبر خادم ZERO STUDIO.</p>';
  $("imageResultReport").textContent = "";
  $("generateImageButton").disabled = true;
  setImageStatus("في قائمة الانتظار", "pending");
  showImageProgress("الاتصال الآمن بمحرك Z-Anime...", "", 18);

  activeImageSubmission = new AbortController();
  try {
    const { width, height } = parseImageDimensions($("imageAspect").value);
    const steps = Number($("imageVariant").value);
    showImageProgress("إرسال وصف الصورة إلى ZeroGPU عبر الخادم...", "", 35);

    const response = await fetch(`${GENERATION_API}?task=image`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      signal: activeImageSubmission.signal,
      body: JSON.stringify({
        prompt,
        negativePrompt: $("imageNegativePrompt").value.trim(),
        width,
        height,
        steps,
        seed: 42
      })
    });
    if (!response.ok) throw await parseApiError(response);
    const blob = await response.blob();
    if (!blob.type.startsWith("image/") || !blob.size || blob.size > 20 * 1024 * 1024) {
      throw new Error("لم يُرجع محرك الصور ملف صورة صالحاً.");
    }
    const imageInfo = {
      blob,
      url: URL.createObjectURL(blob),
      name: response.headers.get("content-disposition")?.match(/filename="?([^";]+)"?/)?.[1] || "zero-studio-anime.webp"
    };
    renderImageResult(imageInfo, prompt, "اكتمل التوليد عبر مساحة ZERO STUDIO الخاصة.");
    showToast("اكتملت الصورة. راجعها ثم احفظها في مكتبة الأصول.");
  } catch (error) {
    if (error?.name === "AbortError") {
      setImageStatus("تم إلغاء الطلب", "planned");
      $("imageOutput").innerHTML = '<div class="placeholder-sigil">Ⅱ</div><strong>تم إلغاء الطلب</strong>';
      return;
    }
    const quotaExceeded = isQuotaError(error);
    const serverSetup = isServerSetupError(error);
    setImageStatus(quotaExceeded ? "الحصة غير كافية" : "تعذر التوليد", "pending");
    hideImageProgress();
    $("imageOutput").className = "image-output-placeholder";
    $("imageOutput").innerHTML = quotaExceeded
      ? '<div class="placeholder-sigil">⌛</div><strong>حصة ZeroGPU غير كافية</strong><p>لم نستخدم أي خدمة مدفوعة. انتظر تجدد الحصة.</p>'
      : serverSetup
        ? '<div class="placeholder-sigil">🔒</div><strong>إعداد الخادم غير مكتمل</strong><p>يجب إضافة سر HF_TOKEN إلى إعدادات Preview في Vercel مرة واحدة.</p>'
        : '<div class="placeholder-sigil">!</div><strong>لم يكتمل التوليد</strong><p>تعذر على الخادم إكمال الطلب. لم يُستخدم أي مزود مدفوع بديل.</p>';
    showToast(error.message || "تعذر توليد الصورة.", 5200);
  } finally {
    activeImageSubmission = null;
    updateImageButton();
    updateAnimationButton();
  }
}

async function fileToDataUrl(file) {
  let blob = file;
  if (blob.size > 1.8 * 1024 * 1024 && typeof createImageBitmap === "function") {
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
      const maxDimension = 1280;
      const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * Math.min(scale, 1)));
      canvas.height = Math.max(1, Math.round(bitmap.height * Math.min(scale, 1)));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("تعذر تجهيز الصورة للتحريك.");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const toBlob = quality => new Promise(resolve => canvas.toBlob(resolve, "image/webp", quality));
      blob = await toBlob(0.9) || await toBlob(0.8) || blob;
      if (blob.size > 2.8 * 1024 * 1024) blob = await toBlob(0.72) || blob;
    } finally {
      bitmap?.close?.();
    }
  }
  if (blob.size > 3 * 1024 * 1024) {
    throw new Error("حجم الصورة كبير جداً للإرسال الآمن إلى الخادم. اختر صورة أصغر.");
  }
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("تعذر قراءة الصورة المرجعية."));
    reader.readAsDataURL(blob);
  });
}

async function runAnimation(event) {
  event.preventDefault();
  const validation = validateAnimationRequest({
    file: animationFile,
    prompt: $("animationPrompt").value,
    consent: $("spaceConsent").checked
  });
  if (!validation.ok) {
    const messages = {
      missing: "اختر صورة أولًا.",
      type: "نوع الصورة غير مدعوم. استخدم PNG أو JPG أو WebP.",
      size: "حجم الصورة يجب ألا يتجاوز 12MB.",
      prompt: "اكتب وصف الحركة.",
      "prompt-size": "وصف الحركة طويل جدًا.",
      consent: "وافق على إرسال الصورة إلى محرك الفيديو الخاص بالمشروع."
    };
    showToast(messages[validation.reason] || "راجع مدخلات اللقطة.");
    return;
  }
  if (activeSubmission || activeImageSubmission) return showToast("هناك طلب توليد آخر قيد التنفيذ.");

  currentVideo = null;
  $("videoActions").hidden = true;
  $("videoOutput").innerHTML = '<div class="video-placeholder"><span>…</span><strong>نجهّز طلب التحريك</strong><p>المصادقة تتم تلقائياً عبر خادم ZERO STUDIO.</p></div>';
  $("generateAnimationButton").disabled = true;
  $("cancelAnimationButton").hidden = false;
  setAnimationStatus("في قائمة الانتظار", "pending");
  showProgress("تجهيز الصورة للرفع الآمن...", "", 18);

  activeSubmission = new AbortController();
  try {
    const imageDataUrl = await fileToDataUrl(animationFile);
    showProgress("إرسال الصورة إلى محرك AnimeGen الخاص...", "", 34);
    const response = await fetch(`${GENERATION_API}?task=video`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      signal: activeSubmission.signal,
      body: JSON.stringify({
        imageDataUrl,
        prompt: validation.prompt,
        negativePrompt: $("animationNegativePrompt").value.trim(),
        seed: 42
      })
    });
    if (!response.ok) throw await parseApiError(response);
    showProgress("اكتمل التحريك. نستلم ملف MP4...", "", 90);
    const blob = await response.blob();
    if (blob.type !== "video/mp4" || !blob.size || blob.size > 150 * 1024 * 1024) {
      throw new Error("لم يُرجع محرك AnimeGen ملف MP4 صالحاً.");
    }
    await renderVideoResult({
      blob,
      url: URL.createObjectURL(blob),
      name: "zero-studio-anime-clip.mp4"
    }, validation.prompt, animationFile.name);
    showToast("اكتمل المقطع. راجعه ثم احفظه في مكتبة الأصول.");
  } catch (error) {
    if (error?.name === "AbortError") {
      setAnimationStatus("تم إلغاء الطلب", "planned");
      $("videoOutput").innerHTML = '<div class="video-placeholder"><span>Ⅱ</span><strong>تم إلغاء الطلب</strong><p>لم يكتمل إنتاج المقطع.</p></div>';
      return;
    }
    const quotaExceeded = isQuotaError(error);
    const serverSetup = isServerSetupError(error);
    const userMessage = quotaExceeded
      ? "حصة ZeroGPU اليومية غير كافية لهذا الطلب. لم نستخدم خدمة مدفوعة."
      : serverSetup
        ? "إعداد المصادقة الآمنة على خادم Vercel غير مكتمل بعد."
        : "تعذر إكمال توليد الفيديو. لم يُستخدم أي مزود مدفوع بديل.";
    setAnimationStatus(quotaExceeded ? "الحصة غير كافية" : "تعذر التوليد", "pending");
    hideProgress();
    showToast(userMessage, 5200);
    $("videoOutput").innerHTML = quotaExceeded
      ? '<div class="video-placeholder"><span>⌛</span><strong>حصة ZeroGPU غير كافية</strong><p>انتظر تجدد الحصة قبل المحاولة التالية.</p></div>'
      : serverSetup
        ? '<div class="video-placeholder"><span>🔒</span><strong>إعداد الخادم غير مكتمل</strong><p>أضف سر HF_TOKEN إلى بيئة Preview في Vercel مرة واحدة. لن يُطلب الرمز داخل التطبيق.</p></div>'
        : '<div class="video-placeholder"><span>!</span><strong>لم يكتمل توليد المقطع</strong><p>تعذر على الخادم إكمال الطلب. لم يُستخدم أي مزود مدفوع بديل.</p></div>';
  } finally {
    activeSubmission = null;
    $("cancelAnimationButton").hidden = true;
    updateImageButton();
    updateAnimationButton();
  }
}

function cancelAnimation() {
  try { activeSubmission?.abort?.(); } catch {}
  activeSubmission = null;
  setAnimationStatus("تم إلغاء الطلب", "planned");
  hideProgress();
  $("cancelAnimationButton").hidden = true;
  updateImageButton();
  updateAnimationButton();
  showToast("تم إلغاء الطلب الحالي.");
}

async function saveCurrentClip() {
  if (!currentVideo?.blob) return showToast("لا يوجد مقطع لحفظه.");
  const id = makeId("clip");
  const fileId = makeId("video-file");
  const createdAt = currentVideo.createdAt || new Date().toISOString();
  try {
    await saveBlob({
      id: fileId,
      blob: currentVideo.blob,
      name: currentVideo.name || "zero-studio-anime-clip.mp4",
      type: "video/mp4",
      createdAt
    });
    const asset = {
      id,
      fileId,
      type: "video",
      name: `لقطة ${state.shots.length + 1}`,
      source: `Hugging Face private Space: ${ANIME_VIDEO_SPACE.id}`,
      model: ANIME_VIDEO_SPACE.modelId,
      prompt: currentVideo.prompt,
      inputName: currentVideo.inputName,
      createdAt,
      persistence: "local-indexeddb"
    };
    state.assets.unshift(asset);
    state.shots.push({
      id: makeId("shot"),
      assetId: id,
      name: asset.name,
      prompt: currentVideo.prompt,
      createdAt
    });
    persistState();
    await renderAssets();
    renderShots();
    showToast("حُفظ ملف MP4 نفسه في مكتبة الأصول المحلية.");
  } catch (error) {
    showToast(String(error?.message || error), 5200);
  }
}

async function downloadCurrentVideo() {
  if (!currentVideo?.blob) return showToast("لا يوجد مقطع لتنزيله.");
  try {
    const localUrl = URL.createObjectURL(currentVideo.blob);
    const anchor = document.createElement("a");
    anchor.href = localUrl;
    anchor.download = currentVideo.name || "zero-studio-anime-clip.mp4";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(localUrl), 60000);
  } catch {
    showToast("تعذر تنزيل ملف MP4 من الذاكرة المحلية.");
  }
}

async function renderAssets() {
  const grid = $("assetLibraryGrid");
  if (!state.assets.length) {
    grid.className = "asset-grid empty-state";
    grid.innerHTML = '<div class="empty-icon">▦</div><strong>المكتبة فارغة</strong><p>احفظ شخصية أو مقطعًا ليظهر هنا.</p>';
    return;
  }
  grid.className = "asset-grid";
  grid.replaceChildren();
  for (const asset of state.assets) {
    const card = document.createElement("article");
    card.className = "asset-card";
    const preview = document.createElement("div");
    preview.className = "asset-preview";
    const stored = asset.fileId ? await readBlob(asset.fileId).catch(() => null) : null;
    if (asset.type === "video") {
      const video = document.createElement("video");
      video.muted = true;
      video.preload = "metadata";
      if (stored?.blob) {
        const url = makeImageUrl(stored.blob);
        Object.defineProperty(asset, "runtimeUrl", { value: url, writable: true, configurable: true, enumerable: false });
        video.src = url;
      } else if (asset.url) {
        video.src = asset.url;
      }
      preview.append(video);
    } else if (stored?.blob) {
      const img = document.createElement("img");
      img.src = makeImageUrl(stored.blob);
      img.alt = asset.name;
      preview.append(img);
    }
    const body = document.createElement("div");
    body.className = "asset-body";
    body.innerHTML = `<strong>${safeText(asset.name)}</strong><small>${asset.type === "video" ? "مقطع فيديو · " : "صورة · "}${safeText((asset.createdAt || "").slice(0, 10))}</small>`;
    const actions = document.createElement("div");
    actions.className = "asset-actions";
    const remove = document.createElement("button");
    remove.className = "small-button";
    remove.type = "button";
    remove.textContent = "حذف";
    remove.addEventListener("click", () => deleteAsset(asset.id));
    actions.append(remove);
    body.append(actions);
    card.append(preview, body);
    grid.append(card);
  }
}

async function deleteAsset(id) {
  const asset = state.assets.find(item => item.id === id);
  if (!asset) return;
  state.assets = state.assets.filter(item => item.id !== id);
  state.shots = state.shots.filter(item => item.assetId !== id);
  if (asset.fileId) await removeBlob(asset.fileId).catch(() => {});
  persistState();
  await renderAssets();
  renderShots();
  showToast("تم حذف الأصل من المشروع.");
}

function renderShots() {
  const root = $("shotBoard");
  const shots = state.shots;
  if (!shots.length) {
    root.className = "empty-state";
    root.innerHTML = '<div class="empty-icon">▤</div><strong>لا توجد لقطات بعد</strong><p>أنشئ أول مقطع من استوديو التحريك ثم احفظه في مكتبة الأصول.</p>';
    return;
  }
  root.className = "shot-list";
  root.replaceChildren();
  for (const shot of shots) {
    const asset = state.assets.find(item => item.id === shot.assetId);
    const row = document.createElement("div");
    row.className = "shot-row";
    const thumb = document.createElement("video");
    thumb.className = "shot-thumb";
    thumb.src = asset?.runtimeUrl || asset?.url || "";
    thumb.muted = true;
    thumb.preload = "metadata";
    const details = document.createElement("div");
    details.innerHTML = `<strong>${safeText(shot.name)}</strong><small>${safeText(shot.prompt)}</small>`;
    const deleteButton = document.createElement("button");
    deleteButton.className = "small-button";
    deleteButton.type = "button";
    deleteButton.textContent = "إزالة من اللوحة";
    deleteButton.addEventListener("click", () => {
      state.shots = state.shots.filter(item => item.id !== shot.id);
      persistState();
      renderShots();
    });
    row.append(thumb, details, deleteButton);
    root.append(row);
  }
}

function exportProject() {
  const manifest = makeProjectManifest(state);
  const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${(state.projectName || "zero-studio-project").replace(/[^\p{L}\p{N}-]+/gu, "-").slice(0, 60)}.json`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
  showToast("تم تصدير بيان المشروع. ملفات الفيديو تُحفظ منفصلة بصيغة MP4.");
}

function updateComputeTaskControls() {
  const task = $("computeTask").value;
  const isImage = task === "image";
  $("computeImageOptions").hidden = !isImage;
  $("computeReferenceField").hidden = isImage;
  $("computePrompt").maxLength = isImage ? 3000 : 2000;
  $("computeNegativePrompt").maxLength = isImage ? 1500 : 1000;
  $("computePrompt").placeholder = isImage
    ? "اكتب وصف الشخصية أو الخلفية أو اللقطة..."
    : "اكتب وصف الحركة المطلوبة واتجاه الحركة والكاميرا...";
  $("computeModelSummary").textContent = isImage
    ? "Z-Anime · SeeSee21/Z-Anime · ZeroGPU خاص"
    : "AnimeGen I2V · Wan 2.2 · ZeroGPU خاص";
  $("runComputeJobButton").disabled = Boolean(activeComputeSubmission) || !computeGatewayEngines[task];
}

function setComputeProgress(title, message, visible = true) {
  $("computeProgress").hidden = !visible;
  $("computeProgressTitle").textContent = title;
  $("computeProgressText").textContent = message;
}

function setComputeEngineState(id, accessible, stage = "") {
  const pill = $(id);
  pill.className = "status-pill " + (accessible ? "ready" : "warning");
  if (!accessible) {
    pill.textContent = "غير متاح";
    return;
  }
  const runtimeStage = String(stage).toUpperCase();
  pill.textContent = runtimeStage === "SLEEPING"
    ? "الوصول متاح — نائم"
    : runtimeStage === "RUNNING"
      ? "Space يعمل · النموذج غير مختبَر"
      : "بيانات الوصول متاحة";
}

function updateComputeGatewayHealth(payload) {
  const image = Boolean(payload?.imageEngine?.accessible);
  const video = Boolean(payload?.videoEngine?.accessible);
  computeGatewayEngines = { image, video };
  setComputeEngineState("computeImageEngineState", image, payload?.imageEngine?.stage);
  setComputeEngineState("computeVideoEngineState", video, payload?.videoEngine?.stage);
  const pill = $("computeGatewayPill");
  if (image && video) {
    pill.className = "status-pill ready";
    pill.textContent = "بيانات المحركين متاحة";
    $("computeGatewayMessage").textContent = "هذا الفحص يؤكد فقط إمكانية قراءة بيانات مساحتي Space. لا يؤكد اكتمال تحميل النموذج أو جودة الصورة؛ لا نعدّ أي مهمة ناجحة إلا بعد استلام ملف صورة صالح.";
  } else if (image || video) {
    pill.className = "status-pill warning";
    pill.textContent = "وصول جزئي للبيانات";
    $("computeGatewayMessage").textContent = "يمكن قراءة بيانات Space لأحد المحركين فقط. هذا لا يؤكد أن النموذج محمّل؛ ولن يحدث أي تحويل إلى خدمة مدفوعة.";
  } else {
    pill.className = "status-pill warning";
    pill.textContent = "غير جاهز";
    $("computeGatewayMessage").textContent = payload?.message || "تعذر التحقق من الوصول إلى المحركات الخاصة. لم يبدأ أي توليد.";
  }
  $("runComputeJobButton").disabled = Boolean(activeComputeSubmission) || !computeGatewayEngines[$("computeTask").value];
}

function renderComputeJobs() {
  const root = $("computeJobsList");
  const jobs = Array.isArray(state.computeJobs) ? state.computeJobs : [];
  $("computeJobCount").textContent = jobs.length;
  if (!jobs.length) {
    root.className = "empty-state";
    root.innerHTML = '<div class="empty-icon">⌘</div><strong>لا توجد مهام بعد</strong><p>ستظهر هنا كل مهمة ترسلها إلى محركات ZERO STUDIO.</p>';
    return;
  }
  root.className = "compute-job-list";
  root.replaceChildren();
  for (const job of jobs) {
    const row = document.createElement("div");
    row.className = "compute-job-row";
    const details = document.createElement("div");
    details.className = "compute-job-meta";
    const title = document.createElement("strong");
    title.textContent = (job.task === "video" ? "AnimeGen I2V" : "Z-Anime") + " · " + String(job.id).slice(-12);
    const description = document.createElement("small");
    description.textContent = String(job.prompt || "").slice(0, 150);
    const meta = document.createElement("small");
    meta.textContent = "بوابة ZERO STUDIO · " + new Date(job.createdAt || Date.now()).toLocaleString() + " · " + computeJobStatusLabel(job.status);
    details.append(title, description, meta);
    if (job.errorMessage) {
      const error = document.createElement("small");
      error.textContent = String(job.errorMessage).slice(0,220);
      error.className = "compute-job-error";
      details.append(error);
    }
    row.append(details);
    const status = document.createElement("span");
    status.className = "status-pill " + (
      job.status === "succeeded" ? "ready" :
      job.status === "quota_exhausted" || job.status === "failed" ? "warning" : "pending"
    );
    status.textContent = computeJobStatusLabel(job.status);
    row.append(status);
    root.append(row);
  }
}

function showComputeResult(blob, task) {
  if (computeResultObjectUrl) URL.revokeObjectURL(computeResultObjectUrl);
  computeResultObjectUrl = URL.createObjectURL(blob);
  const root = $("computeResultPreview");
  root.replaceChildren();
  const media = document.createElement(task === "video" ? "video" : "img");
  if (task === "video") {
    media.controls = true;
    media.playsInline = true;
    media.preload = "metadata";
  } else {
    media.alt = "نتيجة Z-Anime — قيد المراجعة";
    media.loading = "eager";
  }
  media.src = computeResultObjectUrl;
  root.append(media);
  root.hidden = false;
  $("computeResultSummary").hidden = false;
  $("computeResultSummary").textContent = "حُفظ الأصل في مكتبة المشروع تلقائيًا. راجع الصورة أو المقطع قبل اعتماده في الإنتاج.";
}

async function saveComputeOutput(job, blob, fileName) {
  const isVideo = job.task === "video";
  const createdAt = new Date().toISOString();
  const assetId = makeId(isVideo ? "compute-video" : "compute-image");
  const fileId = makeId("compute-file");
  await saveBlob({ id: fileId, blob, name: fileName, type: blob.type, createdAt });
  const asset = {
    id: assetId,
    fileId,
    type: isVideo ? "video" : "image",
    name: isVideo ? "مقطع AnimeGen" : "صورة Z-Anime",
    source: "ZERO STUDIO private ZeroGPU gateway",
    model: job.model.id,
    prompt: job.prompt,
    createdAt,
    persistence: "local-indexeddb",
    approval: "pending-human-review",
    computeJobId: job.id,
    computeEnvironment: { provider: "huggingface-zero-gpu", paidFallback: false }
  };
  state.assets.unshift(asset);
  if (isVideo) {
    state.shots.push({ id: makeId("shot"), assetId, name: asset.name, prompt: job.prompt, createdAt });
  }
  state.computeJobs = upsertComputeJob(state.computeJobs, job, {
    status: "succeeded",
    completedAt: createdAt,
    outputAssetId: assetId
  });
  persistState();
  await renderAssets();
  renderShots();
  renderComputeJobs();
  showComputeResult(blob, job.task);
}

async function runComputeJob(event) {
  event.preventDefault();
  if (activeComputeSubmission || activeSubmission || activeImageSubmission) return showToast("هناك مهمة توليد أخرى قيد التنفيذ.");
  const task = $("computeTask").value;
  const referenceFile = task === "video" ? $("computeReferenceInput").files?.[0] || null : null;
  if (!computeGatewayEngines[task]) return showToast("محرك المهمة غير متاح حاليًا. حدّث فحص الاتصال قبل المحاولة.", 5000);

  let imageDimensions = { width: 832, height: 1216 };
  let job;
  try {
    if (task === "image") imageDimensions = parseImageDimensions($("computeImageSize").value);
    job = createComputeJob({
      task,
      prompt: $("computePrompt").value,
      negativePrompt: $("computeNegativePrompt").value,
      provider: "zero-studio-gateway",
      projectName: state.projectName,
      referenceFile,
      parameters: task === "image"
        ? { ...imageDimensions, steps: Number($("computeImageSteps").value), seed: Math.floor(Math.random() * 2147483647) }
        : { seed: Math.floor(Math.random() * 2147483647) }
    });
  } catch (error) {
    return showToast(String(error?.message || error), 5200);
  }

  activeComputeSubmission = new AbortController();
  const runButton = $("runComputeJobButton");
  runButton.disabled = true;
  const queuedJob = { ...job, provider: "zero-studio-gateway", status: "queued" };
  state.computeJobs = upsertComputeJob(state.computeJobs, queuedJob);
  persistState();
  renderComputeJobs();
  $("computeResultPreview").hidden = true;
  $("computeResultSummary").hidden = true;
  setComputeProgress("أُرسلت المهمة إلى بوابة GPU", "ينتظر الطلب دوره في طابور ZeroGPU الخاص بالمشروع…");

  try {
    const body = { prompt: job.prompt, negativePrompt: job.negativePrompt, seed: job.parameters.seed };
    if (task === "image") {
      body.width = job.parameters.width;
      body.height = job.parameters.height;
      body.steps = job.parameters.steps;
    } else {
      setComputeProgress("تجهيز صورة التحريك", "نضغط الصورة المرجعية ثم نرسلها إلى محرك AnimeGen…");
      body.imageDataUrl = await fileToDataUrl(referenceFile);
    }

    state.computeJobs = upsertComputeJob(state.computeJobs, queuedJob, { status: "running" });
    persistState();
    renderComputeJobs();
    setComputeProgress(
      "يجري التوليد على GPU",
      task === "image"
        ? "Z-Anime يعالج وصف الصورة. قد ينتظر الطلب في طابور المحرك قبل بدء التوليد…"
        : "AnimeGen يعالج الصورة المرجعية ويُنشئ مقطعًا قصيرًا. قد تستغرق المهمة وقتًا أطول…"
    );

    const response = await fetch(GENERATION_API + "?task=" + encodeURIComponent(task), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      signal: activeComputeSubmission.signal,
      body: JSON.stringify(body)
    });
    if (!response.ok) throw await parseApiError(response);
    const blob = await response.blob();
    const maxBytes = task === "image" ? 20 * 1024 * 1024 : 150 * 1024 * 1024;
    const validType = task === "image"
      ? ["image/png", "image/jpeg", "image/webp"].includes(blob.type)
      : blob.type === "video/mp4";
    if (!blob.size || blob.size > maxBytes || !validType) throw new Error("أعاد المحرك ملفًا غير صالح أو أكبر من الحد المسموح.");
    const disposition = response.headers.get("content-disposition") || "";
    const fileName = disposition.match(/filename="?([^";]+)"?/)?.[1] ||
      (task === "video" ? "zero-studio-anime.mp4" : "zero-studio-anime.png");
    await saveComputeOutput(queuedJob, blob, fileName);
    setComputeProgress("اكتملت المهمة", "تم حفظ النتيجة في مكتبة المشروع. راجعها قبل اعتمادها.", false);
    showToast("اكتمل التوليد وحُفظ الأصل داخل ZERO STUDIO.");
  } catch (error) {
    const quota = isQuotaError(error);
    const status = quota ? "quota_exhausted" : "failed";
    state.computeJobs = upsertComputeJob(state.computeJobs, queuedJob, {
      status,
      errorMessage: String(error?.message || error).slice(0, 260),
      failedAt: new Date().toISOString()
    });
    persistState();
    renderComputeJobs();
    setComputeProgress(
      quota ? "انتهت الحصة المجانية" : "تعذر إكمال المهمة",
      quota
        ? "لم يبدأ مزود مدفوع. احتُفظ بالمهمة في السجل ويمكن إعادة المحاولة عند تجدد الحصة."
        : String(error?.message || error).slice(0, 260),
      true
    );
    showToast(quota
      ? "انتهت حصة ZeroGPU المجانية. لم يتم استدعاء أي خدمة مدفوعة."
      : String(error?.message || error), 6500);
  } finally {
    activeComputeSubmission = null;
    runButton.disabled = !computeGatewayEngines[$("computeTask").value];
  }
}

function bindEvents() {
  document.querySelectorAll("[data-panel]").forEach(button => button.addEventListener("click", () => setPanel(button.dataset.panel)));
  document.querySelectorAll("[data-go]").forEach(button => button.addEventListener("click", () => setPanel(button.dataset.go)));
  $("projectNameInput").addEventListener("input", event => {
    state.projectName = event.target.value.slice(0, 80) || "مشروع جديد";
    $("projectTitleTop").textContent = state.projectName;
    $("productionProjectName").textContent = state.projectName;
    persistState();
  });
  $("characterReferenceInput").addEventListener("change", event => {
    const file = event.target.files?.[0] || null;
    if (file && file.size > 12 * 1024 * 1024) {
      event.target.value = "";
      return showToast("حجم المرجع أكبر من 12MB.");
    }
    setCharacterFile(file);
  });
  $("characterForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (!characterFile) return showToast("أضف صورة مرجعية للشخصية أولًا.");
    const name = $("characterName").value.trim();
    if (!name) return showToast("اسم الشخصية مطلوب.");
    try {
      const fileId = makeId("character-image");
      await saveBlob({ id: fileId, blob: characterFile, name: characterFile.name, type: characterFile.type, createdAt: new Date().toISOString() });
      state.characters.push({ id: makeId("character"), name, description: $("characterDescription").value.trim(), referenceAssetId: fileId, createdAt: new Date().toISOString(), approval: "pending-human-review" });
      persistState();
      await renderCharacters();
      event.target.reset();
      setCharacterFile(null);
      showToast("حُفظت الشخصية في المكتبة المحلية. راجع المرجع قبل اعتماده.");
    } catch (error) {
      showToast(String(error?.message || error));
    }
  });
  $("animationImageInput").addEventListener("change", event => {
    const file = event.target.files?.[0] || null;
    if (file && file.size > 12 * 1024 * 1024) {
      event.target.value = "";
      return showToast("حجم الصورة أكبر من 12MB.");
    }
    setAnimationFile(file);
  });
  ["animationPrompt", "spaceConsent"].forEach(id => $(id).addEventListener(id === "animationPrompt" ? "input" : "change", updateAnimationButton));
  $("animationForm").addEventListener("submit", runAnimation);
  $("cancelAnimationButton").addEventListener("click", cancelAnimation);
  $("generateImageButton").addEventListener("click", runImageGeneration);
  $("saveGeneratedImageButton").addEventListener("click", saveCurrentImage);
  $("downloadGeneratedImageButton").addEventListener("click", downloadCurrentImage);
  ["imagePrompt", "imageNegativePrompt", "imageAspect", "imageVariant"].forEach(id => {
    $(id).addEventListener(id === "imagePrompt" || id === "imageNegativePrompt" ? "input" : "change", updateImageButton);
  });
  $("downloadVideoButton").addEventListener("click", downloadCurrentVideo);
  $("saveClipToLibraryButton").addEventListener("click", saveCurrentClip);
  $("computeTask").addEventListener("change", updateComputeTaskControls);
  $("computeJobForm").addEventListener("submit", runComputeJob);
  $("exportProjectButton").addEventListener("click", exportProject);
  window.addEventListener("hashchange", () => setPanel(location.hash.slice(1) || "overview"));
}

function renderComputeQuota(payload) {
  computeQuotaInfo = payload?.ok ? payload : null;
  const target = $("computeQuotaStatus");
  if (!target) return;
  if (!payload?.ok) {
    target.textContent = payload?.message || "تعذر قراءة الحصة الفعلية من Hugging Face.";
    target.className = "field-hint warning-text";
    return;
  }
  const minutes = Math.floor(payload.remainingSeconds / 60);
  const seconds = Math.floor(payload.remainingSeconds % 60);
  const totalMinutes = Math.floor(payload.baseSeconds / 60);
  let message = `رصيد ZeroGPU: ${minutes} دقيقة و${seconds} ثانية متبقية من أصل ${totalMinutes} دقيقة.`;
  if (payload.resetsAt) {
    const date = new Date(payload.resetsAt);
    if (!Number.isNaN(date.getTime())) message += " | موعد التجديد: " + date.toLocaleString();
  } else {
    message += " | لم يحدد المزود موعد التجديد بعد.";
  }
  target.textContent = message;
  target.className = payload.remainingSeconds > 0 ? "field-hint" : "field-hint warning-text";
}

async function checkServerConnection() {
  const statusText = $("serverAuthStatusText");
  const quotaTarget = $("computeQuotaStatus");
  try {
    const [healthResponse, quotaResponse] = await Promise.all([
      fetch(`${GENERATION_API}?task=health`, { cache: "no-store" }),
      fetch(`${GENERATION_API}?task=quota`, { cache: "no-store" })
    ]);
    const [result, quota] = await Promise.all([healthResponse.json(), quotaResponse.json()]);
    updateComputeGatewayHealth(result);
    renderComputeQuota(quota);
    if (statusText) {
      statusText.textContent = result.privateSpacesAccessible
        ? "تم التحقق من محركي ZERO STUDIO الخاصين. المصادقة محفوظة على الخادم ولا تحتاج إلى إدخال أي رمز."
        : result.configured
          ? "رمز الخادم موجود، لكن الوصول إلى أحد محركي GPU الخاصين غير متاح حاليًا."
          : "لم يُضبط رمز الوصول لمحركات ZERO STUDIO الخاصة في بيئة Preview.";
    }
  } catch {
    updateComputeGatewayHealth({ configured: false, message: "تعذر الوصول إلى بوابة GPU. لم يبدأ أي توليد." });
    if (quotaTarget) quotaTarget.textContent = "تعذر قراءة رصيد ZeroGPU حالياً.";
    if (statusText) statusText.textContent = "تعذر فحص خادم ZERO STUDIO. لم يبدأ أي توليد.";
  }
}

async function init() {
  loadState();
  bindEvents();
  updateCounters();
  await Promise.all([renderCharacters(), renderAssets()]);
  updateComputeTaskControls();
  renderComputeJobs();
  checkServerConnection();
  updateImageButton();
  updateAnimationButton();
  renderShots();
  const initialPanel = location.hash.slice(1);
  if (initialPanel) setPanel(initialPanel);
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
  try { await openDatabase(); }
  catch { showToast("التخزين المحلي غير متاح؛ بعض ميزات المكتبة لن تعمل."); }
}

init().catch(error => {
  console.error("ZERO_STUDIO_INIT_FAILED", error);
  showToast("تعذر بدء الاستوديو. حدّث الصفحة وحاول مجددًا.", 5000);
});
