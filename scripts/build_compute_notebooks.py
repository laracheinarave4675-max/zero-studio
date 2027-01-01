#!/usr/bin/env python3
"""Rebuild the committed Kaggle and Colab notebooks from compute/zero_compute.py."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RUNNER = (ROOT / "compute" / "zero_compute.py").read_text(encoding="utf-8")

def lines(value):
    parts = value.splitlines(keepends=True)
    if value.endswith(("\n", "\r")):
        parts.append("")
    return parts if parts else [""]

def md(value):
    return {"cell_type": "markdown", "metadata": {}, "source": lines(value)}

def code(value):
    return {"cell_type": "code", "execution_count": None, "metadata": {}, "outputs": [], "source": lines(value)}

setup = '%pip install -q "diffusers==0.44.0" "transformers==5.27.1" "accelerate>=1.1.0" "safetensors>=0.8.0" "peft>=0.22.0" huggingface_hub imageio imageio-ffmpeg'
preflight = "import platform\nimport torch\n\nprint(\"ZERO STUDIO — GPU PREFLIGHT\")\nprint(\"Python:\", platform.python_version())\nprint(\"PyTorch:\", torch.__version__)\nprint(\"CUDA available:\", torch.cuda.is_available())\n\nif not torch.cuda.is_available():\n    raise RuntimeError(\n        \"لم يتم تخصيص GPU لهذه الجلسة. افتح Session Options واختر Accelerator = GPU. \"\n        \"لم يتم تنزيل أوزان النماذج أو بدء التوليد.\"\n    )\n\nprint(\"GPU count:\", torch.cuda.device_count())\nfor index in range(torch.cuda.device_count()):\n    properties = torch.cuda.get_device_properties(index)\n    free_bytes, total_bytes = torch.cuda.mem_get_info(index)\n    print(f\"GPU {index}: {properties.name}\")\n    print(f\"  VRAM total: {total_bytes / (1024 ** 3):.2f} GiB\")\n    print(f\"  VRAM free:  {free_bytes / (1024 ** 3):.2f} GiB\")\n    print(f\"  CUDA capability: {properties.major}.{properties.minor}\")\n    try:\n        print(f\"  BF16 supported: {torch.cuda.is_bf16_supported()}\")\n    except Exception:\n        print(\"  BF16 support: unavailable\")\n\nprint(\"\\nتوقف هنا واحتفظ بهذه المعلومات قبل تشغيل خلية التوليد.\")\n"
kaggle_cells = [
    md("""# ZERO STUDIO — Kaggle GPU Runner

هذا الدفتر ينفّذ مهمة واحدة صادرة من ZERO STUDIO باستخدام GPU المجاني في Kaggle.

**قبل التشغيل:**
1. افتح Notebook Settings واختر Accelerator = GPU.
2. فعّل Internet لتنزيل أوزان النماذج العامة من Hugging Face.
3. ارفع ملف `zero-studio-job-….zip` الذي نزّلته من ZERO STUDIO كـ Kaggle Dataset خاصة، ثم أضفه إلى هذا الدفتر من Add Input.
4. شغّل الخلايا بالترتيب.

الحصة والجهاز يحددهما Kaggle وقد يتغيران. لا توجد محاولة لتجاوز حدود الجلسة أو إبقائها متصلة بعد انتهاء الحصة."""),
    code(preflight),
    code(setup),
    code('from pathlib import Path\n\nmatches = sorted(Path("/kaggle/input").rglob("zero-studio-job-*.zip"))\nif not matches:\n    raise FileNotFoundError(\n        "لم أعثر على ملف المهمة. ارفع ZIP كـ Dataset خاصة ثم أضفه من Add Input."\n    )\nif len(matches) > 1:\n    print("ملفات مهام متعددة:", *[str(p) for p in matches], sep="\\n")\n    raise RuntimeError("اترك ملف مهمة واحدًا فقط مضافًا إلى هذا الدفتر.")\nJOB_ZIP_PATH = matches[0]\nprint("المهمة:", JOB_ZIP_PATH.name)'),
    code("%%writefile /kaggle/working/zero_compute.py\n" + RUNNER),
    code('from pathlib import Path\nfrom zero_compute import run_job\n\nOUTPUT_DIR = Path("/kaggle/working/zero-studio-output")\nRESULT_ZIP, RESULT_MANIFEST = run_job(JOB_ZIP_PATH, OUTPUT_DIR)\nprint("اكتملت المهمة:", RESULT_MANIFEST["jobId"])\nprint("النموذج:", RESULT_MANIFEST["model"]["id"])\nprint("الجهاز:", RESULT_MANIFEST["environment"].get("gpuName"))\nprint("زمن التوليد:", RESULT_MANIFEST["metrics"]["elapsedSeconds"], "ثانية")\nprint("ملف النتائج:", RESULT_ZIP)'),
    code('from IPython.display import FileLink, display\ndisplay(FileLink(str(RESULT_ZIP)))')
]
colab_cells = [
    md("""# ZERO STUDIO — Google Colab GPU Runner

هذا الدفتر ينفّذ مهمة واحدة صادرة من ZERO STUDIO. شغّله تفاعليًا داخل Colab؛ لا يستخدم جلسة Colab كخادم دائم.

**قبل التشغيل:** من Runtime → Change runtime type اختر GPU. نوع GPU ومدة الجلسة يحددهما Colab وقد يتغيران. ارفع ZIP المهمة في الخلية التالية، ثم شغّل الخلايا بالترتيب."""),
    code(setup),
    code('from google.colab import files\nfrom pathlib import Path\n\nuploaded = files.upload()\njob_files = [name for name in uploaded if name.startswith("zero-studio-job-") and name.endswith(".zip")]\nif len(job_files) != 1:\n    raise RuntimeError("ارفع ملف ZIP واحدًا فقط صادرًا من ZERO STUDIO.")\nJOB_ZIP_PATH = Path("/content") / job_files[0]\nprint("المهمة:", JOB_ZIP_PATH.name)'),
    code("%%writefile /content/zero_compute.py\n" + RUNNER),
    code('from pathlib import Path\nfrom zero_compute import run_job\n\nOUTPUT_DIR = Path("/content/zero-studio-output")\nRESULT_ZIP, RESULT_MANIFEST = run_job(JOB_ZIP_PATH, OUTPUT_DIR)\nprint("اكتملت المهمة:", RESULT_MANIFEST["jobId"])\nprint("النموذج:", RESULT_MANIFEST["model"]["id"])\nprint("الجهاز:", RESULT_MANIFEST["environment"].get("gpuName"))\nprint("زمن التوليد:", RESULT_MANIFEST["metrics"]["elapsedSeconds"], "ثانية")\nprint("ملف النتائج:", RESULT_ZIP)'),
    code('from google.colab import files\nfiles.download(str(RESULT_ZIP))')
]

def make(cells, metadata):
    return {
        "cells": cells,
        "metadata": {
            "kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
            "language_info": {"name": "python", "version": "3"},
            **metadata
        },
        "nbformat": 4,
        "nbformat_minor": 5
    }

(ROOT / "notebooks").mkdir(exist_ok=True)
(ROOT / "notebooks" / "zero_studio_kaggle.ipynb").write_text(
    json.dumps(make(kaggle_cells, {"kaggle": {"accelerator": "gpu", "isGpuEnabled": True, "isTpuEnabled": False, "isInternetEnabled": True}}), ensure_ascii=False, indent=2),
    encoding="utf-8"
)
(ROOT / "notebooks" / "zero_studio_colab.ipynb").write_text(
    json.dumps(make(colab_cells, {"colab": {"name": "ZERO_STUDIO_Colab.ipynb", "provenance": []}, "accelerator": "GPU"}), ensure_ascii=False, indent=2),
    encoding="utf-8"
)
print("Rebuilt both notebooks.")
