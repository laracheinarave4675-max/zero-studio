from __future__ import annotations

import gc
import hashlib
import json
import platform
import re
import time
import zipfile
from pathlib import Path, PurePosixPath

JOB_FORMAT = "zero-studio-compute-job"
RESULT_FORMAT = "zero-studio-compute-result"
MAX_JOB_BYTES = 32 * 1024 * 1024
MAX_REFERENCE_BYTES = 12 * 1024 * 1024
MODEL_IMAGE = "SeeSee21/Z-Anime"
MODEL_VIDEO = "aidealab/AnimeGen-I2V"
BASE_VIDEO = "Wan-AI/Wan2.2-I2V-A14B-Diffusers"
LIGHTNING = "lightx2v/Wan2.2-Lightning"


def _safe_member(name: str) -> bool:
    return (
        bool(name)
        and not name.startswith("/")
        and "\\" not in name
        and not re.match(r"^[a-z]:", name, re.IGNORECASE)
        and all(part not in ("", ".", "..") for part in name.split("/"))
    )


def _read_job_archive(archive_path: str | Path):
    archive_path = Path(archive_path)
    if not archive_path.is_file() or archive_path.stat().st_size > MAX_JOB_BYTES:
        raise ValueError("ملف مهمة ZERO STUDIO غير موجود أو أكبر من الحد المسموح.")
    with zipfile.ZipFile(archive_path, "r") as zf:
        infos = zf.infolist()
        if len(infos) > 8:
            raise ValueError("ملف المهمة يحتوي على عدد ملفات غير متوقع.")
        names = set()
        total = 0
        for info in infos:
            if not _safe_member(info.filename) or info.filename in names or info.is_dir():
                raise ValueError("ملف المهمة يحتوي على مسار غير آمن أو مكرر.")
            names.add(info.filename)
            total += info.file_size
            if info.file_size > MAX_REFERENCE_BYTES or total > MAX_JOB_BYTES:
                raise ValueError("محتويات ملف المهمة تتجاوز الحد المسموح.")
        if zf.testzip() is not None:
            raise ValueError("فشل فحص سلامة أرشيف المهمة.")
        if "job.json" not in names:
            raise ValueError("ملف job.json مفقود من حزمة المهمة.")
        job = json.loads(zf.read("job.json").decode("utf-8"))
        if job.get("format") != JOB_FORMAT or job.get("version") != 1:
            raise ValueError("إصدار بيان المهمة غير مدعوم.")
        if job.get("task") not in ("image", "video") or not re.fullmatch(
            r"compute-job-[A-Za-z0-9-]{8,100}", str(job.get("id", ""))
        ):
            raise ValueError("معرف المهمة أو نوعها غير صالح.")
        if not isinstance(job.get("prompt"), str) or not job["prompt"].strip() or len(job["prompt"]) > 3000:
            raise ValueError("وصف المهمة غير صالح.")
        task = job["task"]
        expected_model = MODEL_IMAGE if task == "image" else MODEL_VIDEO
        if job.get("model", {}).get("id") != expected_model:
            raise ValueError("معرف النموذج لا يطابق نوع المهمة.")
        reference_bytes = None
        if task == "video":
            reference_name = job.get("input", {}).get("referencePath")
            if (
                not isinstance(reference_name, str)
                or reference_name not in names
                or not reference_name.startswith("inputs/")
                or not reference_name.lower().endswith((".png", ".jpg", ".jpeg", ".webp"))
            ):
                raise ValueError("الصورة المرجعية مفقودة أو غير صالحة في حزمة المهمة.")
            reference_bytes = zf.read(reference_name)
            if not reference_bytes or len(reference_bytes) > MAX_REFERENCE_BYTES:
                raise ValueError("الصورة المرجعية فارغة أو كبيرة جدًا.")
        return job, reference_bytes


def _environment(torch):
    result = {
        "python": platform.python_version(),
        "platform": platform.platform(),
        "torch": getattr(torch, "__version__", "unknown"),
        "cudaAvailable": bool(torch.cuda.is_available()),
        "cudaVersion": getattr(getattr(torch, "version", None), "cuda", None),
        "device": "cpu",
        "gpuName": None,
        "vramBytes": 0,
    }
    if torch.cuda.is_available():
        props = torch.cuda.get_device_properties(0)
        result.update(
            {
                "device": "cuda",
                "gpuName": props.name,
                "vramBytes": int(props.total_memory),
            }
        )
    return result


def _resolved_model_revision(model_id: str, revision: str):
    from huggingface_hub import HfApi

    info = HfApi().model_info(model_id, revision=revision)
    return info.sha


def _run_image(job, output_path: Path, log_lines: list[str]):
    import torch
    from diffusers import ZImagePipeline
    from huggingface_hub import snapshot_download

    if not torch.cuda.is_available():
        raise RuntimeError(
            "لم يتم تفعيل GPU. شغّل دفتر Kaggle أو Colab مع مسرّع GPU، ثم أعد تنفيذ الخلايا."
        )
    requested_revision = str(job.get("model", {}).get("revision") or "main")
    resolved_revision = _resolved_model_revision(MODEL_IMAGE, requested_revision)
    snapshot = snapshot_download(
        repo_id=MODEL_IMAGE,
        revision=resolved_revision,
        allow_patterns=["diffusers/**"],
    )
    pipeline_dir = Path(snapshot) / "diffusers"
    if not (pipeline_dir / "model_index.json").is_file():
        raise FileNotFoundError("لم نعثر على diffusers/model_index.json داخل مستودع Z-Anime.")

    major, _minor = torch.cuda.get_device_capability(0)
    use_bf16 = major >= 8 and torch.cuda.is_bf16_supported()
    dtype = torch.bfloat16 if use_bf16 else torch.float16
    log_lines.append(f"Z-Anime revision: {resolved_revision}")
    log_lines.append(f"GPU: {torch.cuda.get_device_name(0)}")
    log_lines.append(f"Compute dtype: {dtype}")

    pipe = ZImagePipeline.from_pretrained(
        str(pipeline_dir),
        torch_dtype=dtype,
        low_cpu_mem_usage=True,
    )
    pipe.set_progress_bar_config(disable=False)
    pipe.enable_model_cpu_offload()

    params = job.get("parameters", {})
    width = int(params.get("width", 512))
    height = int(params.get("height", width))
    steps = int(params.get("steps", 20))
    guidance = float(params.get("guidanceScale", 4.0))
    seed = int(params.get("seed", 42))
    if (
        width not in (512, 768)
        or height != width
        or steps not in (20, 24, 28, 32)
        or not 3 <= guidance <= 5
    ):
        raise ValueError("إعدادات Z-Anime خارج النطاق المسموح.")

    generator = torch.Generator(device="cuda").manual_seed(seed)
    started = time.perf_counter()
    result = pipe(
        prompt=job["prompt"],
        negative_prompt=job.get("negativePrompt") or None,
        width=width,
        height=height,
        num_inference_steps=steps,
        guidance_scale=guidance,
        generator=generator,
    )
    torch.cuda.synchronize()
    elapsed = time.perf_counter() - started
    result.images[0].save(output_path, format="PNG")
    del result, pipe
    gc.collect()
    torch.cuda.empty_cache()
    return {
        "path": "outputs/generated.png",
        "name": "zero-studio-generated.png",
        "mimeType": "image/png",
        "elapsedSeconds": round(elapsed, 3),
        "seed": seed,
        "parameters": {
            "width": width,
            "height": height,
            "steps": steps,
            "guidanceScale": guidance,
        },
        "model": {
            "id": MODEL_IMAGE,
            "revision": resolved_revision,
            "baseId": "Tongyi-MAI/Z-Image",
        },
    }


def _run_video(job, reference_bytes: bytes, output_path: Path, log_lines: list[str]):
    import io
    import numpy as np
    import torch
    from PIL import Image, ImageOps
    from diffusers import (
        WanImageToVideoPipeline,
        WanTransformer3DModel,
        FlowMatchEulerDiscreteScheduler,
        AutoencoderKLWan,
    )
    from diffusers.utils import export_to_video
    from huggingface_hub import HfApi

    if not torch.cuda.is_available():
        raise RuntimeError(
            "AnimeGen I2V يحتاج إلى GPU؛ لم يتم تشغيل نموذج الفيديو على CPU."
        )
    major, _minor = torch.cuda.get_device_capability(0)
    use_bf16 = major >= 8 and torch.cuda.is_bf16_supported()
    dtype = torch.bfloat16 if use_bf16 else torch.float16
    log_lines.append(f"GPU: {torch.cuda.get_device_name(0)}")
    log_lines.append(f"AnimeGen compute dtype: {dtype}")

    revision = str(job.get("model", {}).get("revision") or "main")
    api = HfApi()
    model_revision = api.model_info(MODEL_VIDEO, revision=revision).sha
    base_revision = api.model_info(BASE_VIDEO, revision="main").sha
    lightning_revision = api.model_info(LIGHTNING, revision="main").sha
    log_lines.extend(
        [
            f"AnimeGen revision: {model_revision}",
            f"Wan base revision: {base_revision}",
            f"Lightning LoRA revision: {lightning_revision}",
        ]
    )

    scheduler = FlowMatchEulerDiscreteScheduler(shift=3.0)
    transformer_high = WanTransformer3DModel.from_pretrained(
        MODEL_VIDEO,
        subfolder="transformer",
        revision=model_revision,
        torch_dtype=dtype,
    )
    transformer_low = WanTransformer3DModel.from_pretrained(
        MODEL_VIDEO,
        subfolder="transformer_2",
        revision=model_revision,
        torch_dtype=dtype,
    )
    vae = AutoencoderKLWan.from_pretrained(
        BASE_VIDEO,
        subfolder="vae",
        revision=base_revision,
        torch_dtype=torch.float32,
    )
    pipe = WanImageToVideoPipeline.from_pretrained(
        BASE_VIDEO,
        transformer=transformer_high,
        transformer_2=transformer_low,
        scheduler=scheduler,
        vae=vae,
        revision=base_revision,
        torch_dtype=dtype,
    )

    high_lora = (
        "Wan2.2-I2V-A14B-4steps-lora-rank64-Seko-V1/"
        "high_noise_model.safetensors"
    )
    low_lora = (
        "Wan2.2-I2V-A14B-4steps-lora-rank64-Seko-V1/"
        "low_noise_model.safetensors"
    )
    pipe.load_lora_weights(
        LIGHTNING,
        weight_name=high_lora,
        revision=lightning_revision,
        adapter_name="high",
    )
    pipe.load_lora_weights(
        LIGHTNING,
        weight_name=low_lora,
        revision=lightning_revision,
        adapter_name="low",
        load_into_transformer_2=True,
    )
    pipe.set_adapters(["high", "low"], adapter_weights=[1.0, 1.0])

    fp8_enabled = False
    if major >= 8 and hasattr(torch, "float8_e4m3fn"):
        try:
            transformer_high.enable_layerwise_casting(
                storage_dtype=torch.float8_e4m3fn,
                compute_dtype=dtype,
            )
            transformer_low.enable_layerwise_casting(
                storage_dtype=torch.float8_e4m3fn,
                compute_dtype=dtype,
            )
            fp8_enabled = True
        except Exception as exc:
            log_lines.append(f"FP8 layerwise casting unavailable: {type(exc).__name__}: {exc}")
    else:
        log_lines.append("FP8 layerwise casting skipped on this GPU architecture.")
    pipe.enable_model_cpu_offload()

    with Image.open(io.BytesIO(reference_bytes)) as opened:
        source = ImageOps.exif_transpose(opened).convert("RGB")
    max_area = 832 * 480
    aspect_ratio = source.height / source.width
    mod_value = pipe.vae_scale_factor_spatial * pipe.transformer.config.patch_size[1]
    height = max(
        mod_value,
        round(np.sqrt(max_area * aspect_ratio)) // mod_value * mod_value,
    )
    width = max(
        mod_value,
        round(np.sqrt(max_area / aspect_ratio)) // mod_value * mod_value,
    )
    source = source.resize((width, height), Image.Resampling.LANCZOS)
    seed = int(job.get("parameters", {}).get("seed", 42))
    started = time.perf_counter()
    frames = pipe(
        image=source,
        prompt="Japanese anime style, " + job["prompt"],
        negative_prompt=job.get("negativePrompt")
        or "3d, cg, photorealistic, flicker, distorted face",
        height=height,
        width=width,
        num_frames=49,
        guidance_scale=1.0,
        num_inference_steps=4,
        generator=torch.Generator(device="cuda").manual_seed(seed),
    ).frames[0]
    torch.cuda.synchronize()
    elapsed = time.perf_counter() - started
    export_to_video(frames, str(output_path), fps=16)
    del frames, pipe, transformer_high, transformer_low, vae
    gc.collect()
    torch.cuda.empty_cache()

    return {
        "path": "outputs/generated.mp4",
        "name": "zero-studio-anime-clip.mp4",
        "mimeType": "video/mp4",
        "elapsedSeconds": round(elapsed, 3),
        "seed": seed,
        "parameters": {
            "width": width,
            "height": height,
            "frames": 49,
            "fps": 16,
            "steps": 4,
            "guidanceScale": 1.0,
            "fp8LayerwiseCasting": fp8_enabled,
        },
        "model": {
            "id": MODEL_VIDEO,
            "revision": model_revision,
            "baseId": BASE_VIDEO,
            "baseRevision": base_revision,
            "lightningId": LIGHTNING,
            "lightningRevision": lightning_revision,
        },
    }


def run_job(job_archive: str | Path, output_dir: str | Path = "."):
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    job, reference_bytes = _read_job_archive(job_archive)
    logs: list[str] = []
    started = time.perf_counter()

    import torch
    env = _environment(torch)
    logs.append(f"Job: {job['id']}")
    logs.append(f"Task: {job['task']}")
    logs.append("Environment: " + json.dumps(env, ensure_ascii=False))

    if job["task"] == "image":
        output_path = output_dir / "generated.png"
        model_result = _run_image(job, output_path, logs)
    else:
        output_path = output_dir / "generated.mp4"
        model_result = _run_video(job, reference_bytes, output_path, logs)

    output_hash = hashlib.sha256(output_path.read_bytes()).hexdigest()
    output_manifest = {
        "path": model_result["path"],
        "name": model_result["name"],
        "mimeType": model_result["mimeType"],
        "size": output_path.stat().st_size,
        "sha256": output_hash,
    }
    completed_at = time.time()
    manifest = {
        "format": RESULT_FORMAT,
        "version": 1,
        "jobId": job["id"],
        "task": job["task"],
        "requestedProvider": job.get("requestedProvider"),
        "project": job.get("project", {}),
        "prompt": job["prompt"],
        "negativePrompt": job.get("negativePrompt", ""),
        "model": model_result["model"],
        "parameters": model_result["parameters"],
        "output": output_manifest,
        "metrics": {
            "elapsedSeconds": model_result["elapsedSeconds"],
            "totalSessionSeconds": round(time.perf_counter() - started, 3),
            "seed": model_result.get("seed"),
        },
        "environment": env,
        "createdAt": job.get("createdAt"),
        "completedAt": time.strftime(
            "%Y-%m-%dT%H:%M:%SZ", time.gmtime(completed_at)
        ),
    }

    result_json = output_dir / "result.json"
    result_json.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    log_path = output_dir / "run.log"
    log_path.write_text("\n".join(logs) + "\n", encoding="utf-8")
    archive_path = output_dir / ("zero-studio-result-" + job["id"] + ".zip")
    with zipfile.ZipFile(archive_path, "w", compression=zipfile.ZIP_STORED) as zf:
        zf.write(result_json, "result.json")
        zf.write(output_path, model_result["path"])
        zf.write(log_path, "run.log")
    return archive_path, manifest
