import {
  ANIME_IMAGE_MODEL,
  ANIME_IMAGE_SPACE,
  ANIME_VIDEO_SPACE,
  validateAnimationRequest,
  extractGradioImageOutput,
  extractGradioVideoOutput,
  resolveGradioFileUrl,
  makeId,
  makeProjectManifest
} from "./anime-studio-core.mjs";

const $ = id => document.getElementById(id);
const DB_NAME = "zero-studio-anime-library";
const DB_VERSION = 1;
const ASSET_STORE = "assets";
const META_KEY = "zero-studio-anime-project-v1";
const GRADIO_CLIENT_URL = "https://cdn.jsdelivr.net/npm/@gradio/client@2.9.0/dist/index.min.js";

let state = {
  projectName: "مشروع جديد",
  characters: [],
  assets: [],
  shots: []
};
let dbPromise;
let characterFile = null;
let animationFile = null;
let currentVideo = null;
let currentImage = null;
let activeSubmission = null;
let activeImageSubmission = null;
let hfSessionToken = "";
let gradioClientModule = null;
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
        shots: Array.isArray(saved.shots) ? saved.shots : []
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

function currentHfToken() {
  return hfSessionToken || $("hfAccessToken")?.value.trim() || $("hfImageAccessToken")?.value.trim() || "";
}

function syncHfToken(sourceId) {
  const source = $(sourceId);
  hfSessionToken = source?.value.trim() || "";
  for (const id of ["hfAccessToken", "hfImageAccessToken"]) {
    const field = $(id);
    if (field && field !== source) field.value = hfSessionToken;
  }
  updateImageButton();
  updateAnimationButton();
}

function updateImageButton() {
  const prompt = $("imagePrompt")?.value.trim() || "";
  $("generateImageButton").disabled = !prompt || prompt.length > 3000 ||
    !currentHfToken() || Boolean(activeSubmission || activeImageSubmission);
}

function updateAnimationButton() {
  const valid = validateAnimationRequest({
    file: animationFile,
    prompt: $("animationPrompt").value,
    consent: $("spaceConsent").checked
  });
  $("generateAnimationButton").disabled = !valid.ok || !currentHfToken() ||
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

function findImageUrl(output) {
  const extracted = extractGradioImageOutput(output);
  if (!extracted) return null;
  const url = resolveGradioFileUrl(extracted.url, ANIME_IMAGE_SPACE.id);
  return url ? { ...extracted, url } : null;
}

function findVideoUrl(output) {
  const extracted = extractGradioVideoOutput(output);
  if (!extracted) return null;
  const url = resolveGradioFileUrl(extracted.url, ANIME_VIDEO_SPACE.id);
  return url ? { ...extracted, url } : null;
}

async function loadGradioClient() {
  if (gradioClientModule) return gradioClientModule;
  const module = await import(GRADIO_CLIENT_URL);
  if (!module.Client || !module.handle_file) throw new Error("تعذر تحميل موصل Gradio الرسمي.");
  gradioClientModule = module;
  return gradioClientModule;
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
  if (!currentImage?.url) throw new Error("لا توجد صورة ناتجة لتنزيلها.");
  const token = currentHfToken();
  const response = await fetch(currentImage.url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!response.ok) throw new Error(`تعذر جلب الصورة من Hugging Face (HTTP ${response.status}).`);
  const blob = await response.blob();
  if (!blob.type.startsWith("image/") || !blob.size || blob.size > 20 * 1024 * 1024) {
    throw new Error("ملف الصورة الناتجة غير صالح أو أكبر من 20MB.");
  }
  return blob;
}
async function saveCurrentImage() {
  if (!currentImage) return showToast("لا توجد صورة لحفظها.");
  try {
    const blob = await fetchCurrentImageBlob();
    const fileId = makeId("image-file");
    await saveBlob({
      id: fileId, blob, name: currentImage.name || "zero-studio-image.webp",
      type: blob.type, createdAt: currentImage.createdAt
    });
    state.assets.unshift({
      id: makeId("anime-image"), fileId, type: "image",
      name: `صورة ${state.assets.filter(asset => asset.type === "image").length + 1}`,
      source: ANIME_IMAGE_SPACE.id, model: ANIME_IMAGE_MODEL.id,
      prompt: currentImage.prompt, createdAt: currentImage.createdAt,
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
async function runImageGeneration() {
  const prompt = $("imagePrompt").value.trim();
  const token = currentHfToken();
  if (!prompt) return showToast("اكتب وصف الصورة أولاً.");
  if (prompt.length > 3000) return showToast("وصف الصورة أطول من الحد المسموح.");
  if (!token) return showToast("أدخل رمز Hugging Face للقراءة في إحدى خانات الاتصال.");
  if (activeSubmission || activeImageSubmission) return showToast("هناك طلب توليد آخر قيد التنفيذ.");
  currentImage = null;
  $("imageActions").hidden = true;
  $("imageOutput").className = "image-output-placeholder";
  $("imageOutput").innerHTML = '<div class="placeholder-sigil">…</div><strong>نجهّز طلب التوليد</strong><p>سيظهر الناتج بعد انتهاء المعالجة.</p>';
  $("imageResultReport").textContent = "";
  $("generateImageButton").disabled = true;
  setImageStatus("في قائمة الانتظار", "pending");
  showImageProgress("الاتصال بمحرك Z-Anime الخاص...", "", 12);
  try {
    const { Client } = await loadGradioClient();
    const client = await Client.connect(ANIME_IMAGE_SPACE.id, { token });
    const size = Number($("imageAspect").value);
    const steps = Number($("imageVariant").value);
    showImageProgress("إرسال وصف الصورة إلى ZeroGPU...", "", 24);
    activeImageSubmission = client.submit("/generate_image", [
      prompt, $("imageNegativePrompt").value.trim(), size, size, steps, 4, 42
    ]);
    updateImageButton();
    updateAnimationButton();
    for await (const message of activeImageSubmission) {
      if (message.type === "status") {
        if (message.stage === "error") throw new Error(message.message || message.code || "تعذر الوصول إلى محرك الصور.");
        const position = Number.isFinite(message.position) ? `الموقع في الصف: ${message.position + 1}` : "";
        const stage = message.stage === "pending" ? "في قائمة انتظار GPU..." :
          message.stage === "generating" ? "محرك Z-Anime يولّد الصورة..." : "استلام النتيجة...";
        const width = message.stage === "pending" ? 32 : message.stage === "generating" ? 72 : 90;
        showImageProgress(stage, position, width);
      } else if (message.type === "data") {
        const imageInfo = findImageUrl(message.data);
        if (!imageInfo) throw new Error("انتهى الطلب دون رابط صورة قابل للعرض.");
        const report = Array.isArray(message.data) && typeof message.data[1] === "string" ? message.data[1] : "";
        renderImageResult(imageInfo, prompt, report);
      } else if (message.type === "error") {
        throw new Error(typeof message.data === "string" ? message.data : "رفض محرك الصور الطلب.");
      }
    }
    if (!currentImage) throw new Error("انتهت جلسة محرك الصور دون نتيجة قابلة للعرض.");
    showToast("اكتملت الصورة. راجعها ثم احفظها في مكتبة الأصول.");
  } catch (error) {
    const message = String(error?.message || error);
    const authRequired = /AuthenticationError|unauthorized|unauthorised|\\b401\\b/i.test(message);
    const quotaExceeded = /quota exceeded|free ZeroGPU quota|GPU quota/i.test(message);
    setImageStatus(authRequired ? "المصادقة مطلوبة" : "تعذر التوليد", "pending");
    hideImageProgress();
    $("imageOutput").className = "image-output-placeholder";
    $("imageOutput").innerHTML = authRequired
      ? '<div class="placeholder-sigil">!</div><strong>المصادقة مطلوبة</strong><p>تحقق من رمز القراءة للحساب المالك للمساحة الخاصة.</p>'
      : quotaExceeded
        ? '<div class="placeholder-sigil">⌛</div><strong>حصة ZeroGPU غير كافية</strong><p>لم نستخدم أي خدمة مدفوعة. انتظر تجدد الحصة قبل المحاولة التالية.</p>'
        : '<div class="placeholder-sigil">!</div><strong>لم يكتمل التوليد</strong><p>راجع اتصال المساحة أو حاول لاحقًا.</p>';
    showToast(authRequired ? "رمز Hugging Face غير صالح أو لا يملك صلاحية القراءة." :
      quotaExceeded ? "حصة ZeroGPU غير كافية لهذا الطلب." :
      (message.length > 160 ? `${message.slice(0, 157)}...` : message), 5200);
  } finally {
    activeImageSubmission = null;
    updateImageButton();
    updateAnimationButton();
  }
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
      missing: "اختر صورة أولًا.", type: "نوع الصورة غير مدعوم. استخدم PNG أو JPG أو WebP.",
      size: "حجم الصورة يجب ألا يتجاوز 12MB.", prompt: "اكتب وصف الحركة.",
      "prompt-size": "وصف الحركة طويل جدًا.", consent: "يجب الموافقة على إرسال الصورة إلى المساحة العامة."
    };
    showToast(messages[validation.reason] || "راجع مدخلات اللقطة.");
    return;
  }

  currentVideo = null;
  $("videoActions").hidden = true;
  $("videoOutput").innerHTML = '<div class="video-placeholder"><span>…</span><strong>نجهّز طلب التحريك</strong><p>سيظهر المقطع عند انتهاء المعالجة.</p></div>';
  $("generateAnimationButton").disabled = true;
  $("cancelAnimationButton").hidden = false;
  setAnimationStatus("في قائمة الانتظار", "pending");
  showProgress("تحميل موصل التحريك...", "", 10);
  let client;
  try {
    const { Client, handle_file } = await loadGradioClient();
    showProgress("الاتصال بمساحة AnimeGen...", "", 16);
    const hfToken = currentHfToken();
    if (!hfToken) throw new Error("أدخل رمز Hugging Face للقراءة في إحدى خانات الاتصال.");
    client = await Client.connect(ANIME_VIDEO_SPACE.id, { token: hfToken });
    showProgress("رفع الصورة المرجعية إلى Hugging Face...", "", 23);
    const imagePayload = await handle_file(animationFile);
    activeSubmission = client.submit("/generate_video", [
      imagePayload, validation.prompt, $("animationNegativePrompt").value.trim(), 42
    ]);
    updateImageButton();
    updateAnimationButton();
    for await (const message of activeSubmission) {
      if (message.type === "status") {
        if (message.stage === "error") {
          throw new Error(message.message || message.code || "AuthenticationError");
        }
        const position = Number.isFinite(message.position) ? `الموقع في الصف: ${message.position + 1}` : "";
        const stage = message.stage === "pending" ? "في قائمة انتظار GPU..." :
          message.stage === "generating" ? "النموذج يعمل على تحريك اللقطة..." :
          message.stage === "complete" ? "استلمنا النتيجة..." : "معالجة الطلب...";
        const width = message.stage === "pending" ? 34 : message.stage === "generating" ? 68 : 90;
        showProgress(stage, position, width);
        setAnimationStatus(message.stage === "generating" ? "قيد التحريك" : "قيد المعالجة", "pending");
      } else if (message.type === "data") {
        const videoInfo = findVideoUrl(message.data);
        if (!videoInfo) throw new Error("انتهى الطلب لكن لم نتمكن من استخراج رابط ملف الفيديو من استجابة المساحة.");
        await renderVideoResult(videoInfo, validation.prompt, animationFile.name);
      } else if (message.type === "error") {
        throw new Error(typeof message.data === "string" ? message.data : "رفضت مساحة التحريك الطلب.");
      }
    }
    if (!currentVideo) throw new Error("انتهت جلسة المساحة دون نتيجة فيديو قابلة للعرض.");
    showToast("اكتمل المقطع. راجعه قبل اعتماده في الإنتاج.");
  } catch (error) {
    const message = String(error?.message || error);
    const authRequired = /AuthenticationError|unauthorized|unauthorised|\\b401\\b/i.test(message);
    const quotaExceeded = /quota exceeded|free ZeroGPU quota|GPU quota/i.test(message);
    const userMessage = authRequired
      ? "تتطلب مساحة الفيديو الخاصة رمز Hugging Face صالحًا بصلاحية القراءة."
      : quotaExceeded
        ? "حصة ZeroGPU اليومية غير كافية لهذا الطلب. لم نستخدم خدمة مدفوعة؛ انتظر تجدد الحصة."
        : message;
    setAnimationStatus(authRequired ? "المصادقة مطلوبة" : "تعذر التوليد", "pending");
    hideProgress();
    showToast(userMessage.length > 180 ? `${userMessage.slice(0, 177)}...` : userMessage, 5200);
    $("videoOutput").innerHTML = authRequired
      ? '<div class="video-placeholder"><span>!</span><strong>المصادقة مطلوبة</strong><p>تحقق من رمز القراءة للحساب المالك لمساحة ZERO STUDIO الخاصة. لا يُحفظ الرمز في بيانات المشروع أو التخزين المحلي.</p><a href="https://huggingface.co/settings/tokens" target="_blank" rel="noopener" class="outline-link">إدارة رموز Hugging Face ↗</a></div>'
      : quotaExceeded
        ? '<div class="video-placeholder"><span>⌛</span><strong>حصة ZeroGPU غير كافية</strong><p>لم نستخدم أي خدمة مدفوعة. انتظر تجدد الحصة قبل تشغيل الفيديو.</p></div>'
        : '<div class="video-placeholder"><span>!</span><strong>لم يكتمل توليد المقطع</strong><p>قد تكون المساحة غير متاحة أو وقع خطأ في المعالجة. لم نستدعِ أي خدمة مدفوعة بديلة.</p><a href="https://huggingface.co/spaces/Laracheina/zero-studio-anime-video" target="_blank" rel="noopener" class="outline-link">فتح محرك الفيديو ↗</a></div>';
  } finally {
    activeSubmission = null;
    $("cancelAnimationButton").hidden = true;
    updateImageButton();
    updateAnimationButton();
  }
}

function cancelAnimation() {
  try { activeSubmission?.cancel?.(); } catch { /* ignore cancellation errors */ }
  activeSubmission = null;
  setAnimationStatus("تم إلغاء الطلب", "planned");
  hideProgress();
  $("cancelAnimationButton").hidden = true;
  updateImageButton();
  updateAnimationButton();
  showToast("تم إرسال طلب الإلغاء. قد يستغرق إيقاف المهمة لحظات.");
}

async function saveCurrentClip() {
  if (!currentVideo) return showToast("لا يوجد مقطع لحفظه.");
  const id = makeId("clip");
  const asset = {
    id,
    type: "video",
    name: `لقطة ${state.shots.length + 1}`,
    url: currentVideo.url,
    source: `Hugging Face private Space: ${ANIME_VIDEO_SPACE.id}`,
    model: ANIME_VIDEO_SPACE.modelId,
    prompt: currentVideo.prompt,
    inputName: currentVideo.inputName,
    createdAt: currentVideo.createdAt,
    persistence: "remote-space-url"
  };
  state.assets.unshift(asset);
  state.shots.push({ id: makeId("shot"), assetId: id, name: asset.name, prompt: currentVideo.prompt, createdAt: asset.createdAt });
  persistState();
  await renderAssets();
  renderShots();
  showToast("حُفظت بيانات المقطع في مكتبة المشروع. نزّل MP4 للاحتفاظ الدائم به.");
}

async function downloadCurrentVideo() {
  if (!currentVideo) return;
  try {
    const token = currentHfToken();
    const response = await fetch(currentVideo.url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!response.ok) throw new Error("تعذر تنزيل الملف من المساحة.");
    const blob = await response.blob();
    const localUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = localUrl;
    anchor.download = currentVideo.name || "zero-studio-anime-clip.mp4";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(localUrl), 60000);
  } catch {
    window.open(currentVideo.url, "_blank", "noopener");
    showToast("فتحنا ملف الفيديو في نافذة جديدة. استخدم قائمة المتصفح لحفظه.");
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
    if (asset.type === "video" && asset.url) {
      const video = document.createElement("video");
      video.src = asset.url;
      video.muted = true;
      video.preload = "metadata";
      preview.append(video);
    } else if (asset.fileId) {
      const stored = await readBlob(asset.fileId).catch(() => null);
      if (stored?.blob) {
        const img = document.createElement("img");
        img.src = makeImageUrl(stored.blob);
        img.alt = asset.name;
        preview.append(img);
      }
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
    thumb.src = asset?.url || "";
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
  $("hfAccessToken").addEventListener("input", () => syncHfToken("hfAccessToken"));
  $("hfImageAccessToken").addEventListener("input", () => syncHfToken("hfImageAccessToken"));
  $("generateImageButton").addEventListener("click", runImageGeneration);
  $("saveGeneratedImageButton").addEventListener("click", saveCurrentImage);
  $("downloadGeneratedImageButton").addEventListener("click", downloadCurrentImage);
  ["imagePrompt", "imageNegativePrompt", "imageAspect", "imageVariant"].forEach(id => {
    $(id).addEventListener(id === "imagePrompt" || id === "imageNegativePrompt" ? "input" : "change", updateImageButton);
  });
  $("downloadVideoButton").addEventListener("click", downloadCurrentVideo);
  $("saveClipToLibraryButton").addEventListener("click", saveCurrentClip);
  $("exportProjectButton").addEventListener("click", exportProject);
  window.addEventListener("hashchange", () => setPanel(location.hash.slice(1) || "overview"));
}

async function init() {
  loadState();
  bindEvents();
  updateCounters();
  await Promise.all([renderCharacters(), renderAssets()]);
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
