"use strict";

const { Readable } = require("node:stream");
const { File } = require("node:buffer");

const IMAGE_SPACE = "Laracheina/zero-studio-z-anime-image";
const VIDEO_SPACE = "Laracheina/zero-studio-anime-video";
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const MAX_OUTPUT_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_PROMPT_LENGTH = 3000;
const MAX_NEGATIVE_PROMPT_LENGTH = 1500;
let gradioModulePromise;

function json(res, status, payload) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  return res.status(status).json(payload);
}

function expectedOrigin(req) {
  const configured = String(process.env.ZERO_STUDIO_APP_ORIGIN || "").trim();
  const origin = String(req.headers.origin || "").trim();
  const host = String(req.headers.host || "").trim().toLowerCase();
  if (!configured || !origin || !host) return false;
  try {
    const parsedConfigured = new URL(configured);
    const parsedOrigin = new URL(origin);
    if (
      parsedConfigured.protocol !== "https:" ||
      parsedOrigin.protocol !== "https:" ||
      parsedOrigin.host.toLowerCase() !== host
    ) return false;

    // Accept the stable branch alias and Vercel's unique deployment URL
    // for this same project/team, while rejecting other origins.
    if (parsedConfigured.origin === parsedOrigin.origin) return true;
    const configuredHost = parsedConfigured.hostname.toLowerCase();
    const originHost = parsedOrigin.hostname.toLowerCase();
    const projectPrefix = configuredHost.split("-git-")[0];
    const teamSuffix = configuredHost.match(/(-studio-[a-z0-9]+\.vercel\.app)$/i)?.[1];
    return Boolean(
      projectPrefix &&
      teamSuffix &&
      originHost.startsWith(projectPrefix + "-") &&
      originHost.endsWith(teamSuffix)
    );
  } catch {
    return false;
  }
}

async function getGradioModule() {
  if (!gradioModulePromise) gradioModulePromise = import("@gradio/client");
  return gradioModulePromise;
}

async function inspectImageGradioAccess(token) {
  const { Client } = await getGradioModule();
  const client = await Client.connect(IMAGE_SPACE, { token });
  const apiInfo = await client.view_api();
  const endpointNames = Object.keys(apiInfo?.named_endpoints || {});
  const imageEndpointAvailable = endpointNames.some(
    name => (name.startsWith("/") ? name.slice(1) : name) === "generate_image"
  );
  return {
    authenticated: true,
    spaceConnected: true,
    imageEndpointAvailable,
    namedEndpointCount: endpointNames.length
  };
}

function safePrompt(value, maxLength, required) {
  if (typeof value !== "string") return null;
  const result = value.trim();
  if ((required && !result) || result.length > maxLength) return null;
  return result;
}

function detectImageMime(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

function decodeImageDataUrl(value) {
  if (typeof value !== "string") return null;
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(value);
  if (!match) return null;
  const buffer = Buffer.from(match[2], "base64");
  if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) return null;
  return { buffer, mimeType: match[1].toLowerCase() };
}

function extractFile(data, spaceId) {
  const first = Array.isArray(data) ? data[0] : data;
  const candidates = [first, first?.image, first?.video, first?.output, first?.file].filter(Boolean);
  let raw = "";
  let name = "";
  for (const candidate of candidates) {
    if (typeof candidate === "string") {
      raw = candidate;
      break;
    }
    if (candidate && typeof candidate === "object") {
      raw = String(candidate.url || candidate.path || candidate.name || "").trim();
      name = String(candidate.orig_name || candidate.name || "").trim();
      if (raw) break;
    }
  }
  if (!raw) return null;

  const spaceSlug = spaceId.replace("/", "-").toLowerCase();
  const base = "https://" + spaceSlug + ".hf.space";
  let url;
  try {
    if (/^https:\/\//i.test(raw)) {
      url = new URL(raw);
    } else if (raw.startsWith("/tmp/")) {
      url = new URL("/gradio_api/file=" + raw, base);
    } else if (raw.startsWith("tmp/")) {
      url = new URL("/gradio_api/file=/" + raw, base);
    } else {
      url = new URL(raw.startsWith("/") ? raw : "/" + raw, base);
    }
  } catch {
    return null;
  }

  // Only fetch output files from this exact private Space's HF host.
  if (url.protocol !== "https:" ||
      !url.hostname.endsWith(".hf.space") ||
      !url.hostname.includes(spaceSlug)) return null;
  return { url: url.toString(), name };
}

function classifyError(error) {
  const text = String(error?.message || error?.name || error || "").toLowerCase();
  if (/quota exceeded|free zerogpu quota|gpu quota|rate.?limit|too many requests|429/.test(text)) {
    return {
      status: 429,
      code: "zerogpu_quota_unavailable",
      message: "حصة ZeroGPU غير كافية لهذا الطلب. لم تُستخدم أي خدمة مدفوعة."
    };
  }
  if (/authenticationerror|unauthorized|unauthorised|invalid token|401|forbidden|403/.test(text)) {
    return {
      status: 503,
      code: "hf_token_invalid",
      message: "رمز الوصول المحفوظ على الخادم لا يملك صلاحية قراءة مساحة ZERO STUDIO الخاصة."
    };
  }
  return {
    status: 502,
    code: "gradio_generation_failed",
    message: "تعذر إكمال الطلب من محرك ZERO STUDIO. لم يُستخدم أي مزوّد بديل مدفوع."
  };
}

async function streamPrivateFile(res, fileInfo, token, task) {
  const response = await fetch(fileInfo.url, {
    method: "GET",
    headers: { Authorization: "Bearer " + token },
    redirect: "follow",
    signal: AbortSignal.timeout(180000)
  });
  if (!response.ok || !response.body) {
    const error = new Error("private_output_fetch_failed_" + response.status);
    error.status = response.status;
    throw error;
  }

  const upstreamType = String(response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();

  if (task === "image") {
    const declaredSize = Number(response.headers.get("content-length") || 0);
    if (declaredSize > MAX_OUTPUT_IMAGE_BYTES) {
      await response.body.cancel().catch(() => {});
      throw new Error("generated_image_exceeds_size_limit");
    }
    const imageBytes = Buffer.from(await response.arrayBuffer());
    const actualType = detectImageMime(imageBytes);
    if (!imageBytes.length || imageBytes.length > MAX_OUTPUT_IMAGE_BYTES || !actualType) {
      throw new Error("generated_image_signature_invalid");
    }
    res.status(200);
    res.setHeader("Content-Type", actualType);
    res.setHeader("Content-Length", String(imageBytes.length));
    res.setHeader("Cache-Control", "no-store, max-age=0");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Content-Disposition", "inline; filename=\"zero-studio-anime" +
      (actualType === "image/png" ? ".png" : actualType === "image/jpeg" ? ".jpg" : ".webp") + "\"");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Zero-Studio-Source", IMAGE_SPACE);
    res.end(imageBytes);
    return;
  }

  const contentType = upstreamType === "video/mp4" ? upstreamType : "video/mp4";
  res.status(200);
  res.setHeader("Content-Type", contentType);
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Content-Disposition", "inline; filename=\"" +
    (task === "image" ? "zero-studio-anime.webp" : "zero-studio-anime.mp4") + "\"");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Zero-Studio-Source", task === "image" ? IMAGE_SPACE : VIDEO_SPACE);

  const stream = Readable.fromWeb(response.body);
  stream.on("error", () => {
    if (!res.writableEnded) res.destroy();
  });
  stream.pipe(res);
}

module.exports = async function handler(req, res) {
  const task = String(req.query?.task || "").trim();

  if (req.method === "GET" && task === "quota") {
    const token = String(process.env.HF_TOKEN || "").trim();
    if (!token) {
      return json(res, 503, {
        ok: false,
        diagnostic: "zero-gpu-quota",
        error: "server_secret_missing",
        message: "لا يوجد HF_TOKEN في بيئة Preview."
      });
    }
    try {
      const response = await fetch("https://huggingface.co/api/spaces/zero-gpu/quota", {
        method: "GET",
        headers: { Authorization: "Bearer " + token },
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(12000)
      });
      if (response.status === 401 || response.status === 403) {
        return json(res, response.status, {
          ok: false,
          diagnostic: "zero-gpu-quota",
          error: "quota_read_permission_missing",
          message: "الرمز يستطيع الوصول إلى Space، لكنه لا يملك صلاحية قراءة بيانات الحصة. يلزم تفعيل Billing > Read billing usage and payment method status."
        });
      }
      if (!response.ok) {
        return json(res, 502, {
          ok: false,
          diagnostic: "zero-gpu-quota",
          error: "quota_endpoint_unavailable",
          message: "تعذر قراءة رصيد ZeroGPU من Hugging Face."
        });
      }
      const data = await response.json();
      const baseSeconds = Number(data.base);
      const remainingSeconds = Number(data.current ?? data.remaining);
      if (!Number.isFinite(baseSeconds) || !Number.isFinite(remainingSeconds)) {
        return json(res, 502, {
          ok: false,
          diagnostic: "zero-gpu-quota",
          error: "quota_response_invalid",
          message: "أعاد Hugging Face بيانات حصة غير مكتملة."
        });
      }
      return json(res, 200, {
        ok: true,
        diagnostic: "zero-gpu-quota",
        baseSeconds,
        remainingSeconds: Math.max(0, remainingSeconds),
        usedSeconds: Math.max(0, baseSeconds - remainingSeconds),
        resetsAt: data.resetsAt ?? data.resets_at ?? null,
        overquotaUsedSeconds: Number(data.overquotaUsed ?? data.overquota_used ?? 0),
        inferenceStarted: false,
        paidFallback: false
      });
    } catch {
      return json(res, 502, {
        ok: false,
        diagnostic: "zero-gpu-quota",
        error: "quota_network_error",
        message: "تعذر الاتصال بخدمة قراءة الحصة. لم يبدأ أي توليد."
      });
    }
  }

  if (req.method === "GET" && task === "diagnostic") {
    const token = String(process.env.HF_TOKEN || "").trim();
    if (!token) {
      return json(res, 503, {
        ok: false,
        diagnostic: "gradio-auth",
        authenticated: false,
        error: "server_secret_missing",
        message: "لا يوجد سر HF_TOKEN في نطاق Preview الحالي."
      });
    }
    try {
      const access = await inspectImageGradioAccess(token);
      return json(res, access.imageEndpointAvailable ? 200 : 502, {
        ok: access.imageEndpointAvailable,
        diagnostic: "gradio-auth",
        ...access,
        inferenceStarted: false,
        paidFallback: false,
        message: access.imageEndpointAvailable
          ? "نجح الرمز في الاتصال بواجهة Gradio الخاصة، وظهر endpoint الخاص بتوليد الصور. لم يبدأ أي توليد."
          : "قبل Gradio الرمز، لكن endpoint الخاص بتوليد الصور غير ظاهر في واجهة Space."
      });
    } catch (error) {
      const detail = String(error?.message || error || "").toLowerCase();
      const rejected = /401|403|unauthori[sz]ed|forbidden|invalid token|authentication/.test(detail);
      return json(res, rejected ? 401 : 502, {
        ok: false,
        diagnostic: "gradio-auth",
        authenticated: !rejected ? null : false,
        spaceConnected: false,
        error: rejected ? "hf_token_rejected_by_gradio" : "gradio_connection_failed",
        errorType: String(error?.name || "Error").slice(0, 60),
        inferenceStarted: false,
        paidFallback: false,
        message: rejected
          ? "رفضت واجهة Gradio رمز الوصول. صلاحية قراءة بيانات Space لا تكفي لهذا الاتصال."
          : "تعذر إكمال فحص Gradio. لم يبدأ توليد ولم تُستهلك حصة GPU."
      });
    }
  }

  if (req.method === "GET") {
    const token = String(process.env.HF_TOKEN || "").trim();
    if (!token) {
      return json(res, 200, {
        ok: false,
        configured: false,
        privateSpacesAccessible: false,
        authentication: "server-side",
        provider: "huggingface-zero-gpu",
        paidFallback: false,
        message: "لم يُضبط رمز الوصول إلى مساحات ZERO STUDIO الخاصة في بيئة Preview."
      });
    }

    async function inspectSpace(spaceId) {
      try {
        const path = spaceId.split("/").map(encodeURIComponent).join("/");
        const response = await fetch("https://huggingface.co/api/spaces/" + path, {
          method: "GET",
          headers: { Authorization: "Bearer " + token },
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.timeout(12000)
        });
        if (!response.ok) return { accessible: false, stage: "unavailable", hardware: "zero-a10g" };
        const payload = await response.json().catch(() => ({}));
        return {
          accessible: true,
          stage: String(payload.runtime?.stage || "unknown"),
          hardware: String(payload.runtime?.hardware?.requested || "zero-a10g")
        };
      } catch {
        return { accessible: false, stage: "unavailable", hardware: "zero-a10g" };
      }
    }

    const [imageEngine, videoEngine] = await Promise.all([
      inspectSpace(IMAGE_SPACE),
      inspectSpace(VIDEO_SPACE)
    ]);
    const privateSpacesAccessible = imageEngine.accessible && videoEngine.accessible;
    return json(res, 200, {
      ok: imageEngine.accessible || videoEngine.accessible,
      configured: true,
      privateSpacesAccessible,
      authentication: "server-side",
      provider: "huggingface-zero-gpu",
      imageEngine,
      videoEngine,
      paidFallback: false,
      verification: "space-metadata-only",
      message: privateSpacesAccessible
        ? "يمكن للخادم قراءة بيانات مساحتي Space الخاصتين. هذا الفحص لا يثبت اكتمال تحميل النموذج أو جودة ناتج التوليد."
        : "تعذر التحقق من الوصول إلى بيانات إحدى مساحتي Space. لم يبدأ أي توليد."
    });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return json(res, 405, { ok: false, error: "method_not_allowed" });
  }

  if (!expectedOrigin(req)) {
    return json(res, 403, {
      ok: false,
      error: "origin_not_allowed",
      message: "مصدر الطلب غير مسموح لهذا الخادم."
    });
  }

  const token = String(process.env.HF_TOKEN || "").trim();
  if (!token) {
    return json(res, 503, {
      ok: false,
      error: "server_secret_missing",
      message: "لم تتم إضافة سر HF_TOKEN إلى بيئة Preview في Vercel بعد. لم يبدأ أي توليد."
    });
  }

  const input = req.body && typeof req.body === "object" ? req.body : {};
  const prompt = safePrompt(input.prompt, task === "image" ? MAX_PROMPT_LENGTH : 2000, true);
  const negativePrompt = safePrompt(
    input.negativePrompt ?? "",
    task === "image" ? MAX_NEGATIVE_PROMPT_LENGTH : 1000,
    false
  );
  if (!prompt || negativePrompt === null) {
    return json(res, 400, {
      ok: false,
      error: "invalid_prompt",
      message: "تحقق من وصف المشهد والوصف السلبي."
    });
  }

  try {
    const { Client, handle_file } = await getGradioModule();
    let spaceId;
    let result;

    if (task === "image") {
      const width = Number(input.width);
      const height = Number(input.height);
      const steps = Number(input.steps);
      const supportedImageSizes = new Set(["512x768", "832x1216", "1024x1024"]);
      if (!supportedImageSizes.has(`${width}x${height}`) || ![28, 32, 40].includes(steps)) {
        return json(res, 400, {
          ok: false,
          error: "invalid_image_settings",
          message: "إعدادات الصورة غير مدعومة."
        });
      }

      spaceId = IMAGE_SPACE;
      const client = await Client.connect(spaceId, { token });
      result = await client.predict("/generate_image", [
        prompt,
        negativePrompt,
        width,
        height,
        steps,
        4,
        Number.isInteger(input.seed) ? input.seed : 42
      ]);
    } else if (task === "video") {
      const image = decodeImageDataUrl(input.imageDataUrl);
      if (!image) {
        return json(res, 413, {
          ok: false,
          error: "invalid_or_large_image",
          message: "لم نستقبل صورة صالحة للتحريك. حاول بصورة أصغر."
        });
      }
      spaceId = VIDEO_SPACE;
      const client = await Client.connect(spaceId, { token });
      const extension = image.mimeType === "image/png" ? "png" :
        image.mimeType === "image/webp" ? "webp" : "jpg";
      const imageFile = new File([image.buffer], "zero-studio-source." + extension, {
        type: image.mimeType
      });
      const imagePayload = await handle_file(imageFile);
      result = await client.predict("/generate_video", [
        imagePayload,
        prompt,
        negativePrompt,
        Number.isInteger(input.seed) ? input.seed : 42
      ]);
    } else {
      return json(res, 400, {
        ok: false,
        error: "invalid_task",
        message: "نوع العملية غير معروف."
      });
    }

    const fileInfo = extractFile(result?.data, spaceId);
    if (!fileInfo) {
      return json(res, 502, {
        ok: false,
        error: "invalid_gradio_output",
        message: "انتهى النموذج دون إرجاع ملف صالح."
      });
    }

    await streamPrivateFile(res, fileInfo, token, task);
  } catch (error) {
    const classified = classifyError(error);
    return json(res, classified.status, {
      ok: false,
      error: classified.code,
      message: classified.message,
      retryable: classified.status === 429 || classified.status >= 500
    });
  }
};

module.exports._test = Object.freeze({ detectImageMime });

module.exports.config = {
  api: {
    bodyParser: { sizeLimit: "6mb" },
    responseLimit: false
  },
  maxDuration: 300
};
