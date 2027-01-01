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

setup = "%pip install -q \"datasets==4.1.1\" \"pyarrow==23.0.1\" \"fsspec[http]>=2023.1.0,<=2025.9.0\" \"diffusers==0.44.0\" \"transformers==5.27.1\" \"huggingface_hub>=2.4.0,<3.0\" \"accelerate>=1.1.0\" \"safetensors>=0.8.0\" \"peft>=0.22.0\" imageio imageio-ffmpeg"
dependency_check = "import accelerate\nimport datasets\nimport diffusers\nimport fsspec\nimport huggingface_hub\nimport peft\nimport pyarrow\nimport torch\nimport transformers\nfrom importlib.metadata import metadata\nfrom packaging.requirements import Requirement\nfrom packaging.version import Version\n\nprint(\"ZERO STUDIO — DEPENDENCY CHECK\")\nprint(\"torch:\", torch.__version__)\nprint(\"accelerate:\", accelerate.__version__)\nprint(\"datasets:\", datasets.__version__)\nprint(\"diffusers:\", diffusers.__version__)\nprint(\"peft:\", peft.__version__)\nprint(\"huggingface_hub:\", huggingface_hub.__version__)\nprint(\"pyarrow:\", pyarrow.__version__)\nprint(\"fsspec:\", fsspec.__version__)\nprint(\"transformers:\", transformers.__version__)\n\ntorch_version = Version(torch.__version__.split(\"+\")[0])\nassert torch_version >= Version(\"2.6.0\"), \"PEFT requires PyTorch 2.6.0 or newer\"\nassert Version(accelerate.__version__) >= Version(\"1.1.0\"), \"Accelerate is too old\"\nassert Version(peft.__version__) >= Version(\"0.22.0\"), \"PEFT is too old\"\nassert datasets.__version__ == \"4.1.1\", \"Expected datasets 4.1.1\"\nassert diffusers.__version__ == \"0.44.0\", \"Expected diffusers 0.44.0\"\nassert transformers.__version__ == \"5.27.1\", \"Expected transformers 5.27.1\"\n\nhub_version = Version(huggingface_hub.__version__)\nassert Version(\"2.4.0\") <= hub_version < Version(\"3.0.0\"), (\n    \"huggingface_hub must be >=2.4.0 and <3.0.0\"\n)\n\narrow_version = Version(pyarrow.__version__)\nassert arrow_version == Version(\"23.0.1\"), (\n    \"Expected pyarrow 23.0.1 to satisfy the Colab cuDF requirement (<24).\"\n)\nassert arrow_version >= Version(\"21.0.0\"), \"datasets 4.1.1 requires pyarrow >=21.0.0\"\n\nfsspec_version = Version(fsspec.__version__)\nassert fsspec_version <= Version(\"2025.9.0\"), (\n    \"datasets 4.1.1 requires fsspec <=2025.9.0\"\n)\n\ncudf_arrow_checks = []\nfor distribution_name in (\"cudf-cu13\", \"cudf-cu12\"):\n    try:\n        distribution = metadata(distribution_name)\n    except Exception:\n        continue\n    for raw_requirement in distribution.get_all(\"Requires-Dist\") or []:\n        requirement = Requirement(raw_requirement)\n        if requirement.name.lower() == \"pyarrow\" and (\n            requirement.marker is None or requirement.marker.evaluate()\n        ):\n            assert arrow_version in requirement.specifier, (\n                f\"{distribution_name} requires {requirement}, found pyarrow {arrow_version}\"\n            )\n            cudf_arrow_checks.append(f\"{distribution_name}: {requirement}\")\nfor check in cudf_arrow_checks:\n    print(\"cuDF compatibility: OK —\", check)\nif not cudf_arrow_checks:\n    print(\"cuDF metadata not present; PyArrow 23.0.1 remains pinned.\")\n\nfrom huggingface_hub import HfApi, snapshot_download\nfrom diffusers import ZImagePipeline\n\nprint(\"ZImagePipeline import: OK\")\nprint(\"ZERO STUDIO dependency check: OK\")\n"
preflight = "import platform\nimport torch\n\nprint(\"ZERO STUDIO — GPU PREFLIGHT\")\nprint(\"Python:\", platform.python_version())\nprint(\"PyTorch:\", torch.__version__)\nprint(\"CUDA available:\", torch.cuda.is_available())\n\nif not torch.cuda.is_available():\n    raise RuntimeError(\n        \"لم يتم تخصيص GPU لهذه الجلسة. افتح Session Options واختر Accelerator = GPU. \"\n        \"لم يتم تنزيل أوزان النماذج أو بدء التوليد.\"\n    )\n\nprint(\"GPU count:\", torch.cuda.device_count())\nfor index in range(torch.cuda.device_count()):\n    properties = torch.cuda.get_device_properties(index)\n    free_bytes, total_bytes = torch.cuda.mem_get_info(index)\n    print(f\"GPU {index}: {properties.name}\")\n    print(f\"  VRAM total: {total_bytes / (1024 ** 3):.2f} GiB\")\n    print(f\"  VRAM free:  {free_bytes / (1024 ** 3):.2f} GiB\")\n    print(f\"  CUDA capability: {properties.major}.{properties.minor}\")\n    try:\n        print(f\"  BF16 supported: {torch.cuda.is_bf16_supported()}\")\n    except Exception:\n        print(\"  BF16 support: unavailable\")\n\nprint(\"\\nتوقف هنا واحتفظ بهذه المعلومات قبل تشغيل خلية التوليد.\")\n"
kaggle_cells = [
    md("""# ZERO STUDIO — Kaggle GPU Runner

هذا الدفتر ينفّذ مهمة واحدة صادرة من ZERO STUDIO باستخدام GPU في Kaggle.

**طريقة الاختبار:**
1. اختر GPU من Notebook Settings → Accelerator.
2. فعّل Internet من إعدادات الجلسة لتنزيل أوزان النماذج العامة.
3. شغّل خلية GPU PREFLIGHT أولًا. ستعرض اسم بطاقة GPU وذاكرتها الحرة والإجمالية.
4. لا تشغّل خلية التوليد قبل مراجعة نتيجة التشخيص والتأكد من توفر الذاكرة.
5. أضف ملف `zero-studio-job-….zip` كمدخل خاص عبر Input → Upload / Add Input.
6. شغّل الخلايا المتبقية بالترتيب.

الحصة ونوع الجهاز يحددهما Kaggle وقد يتغيران. لا يحاول الدفتر تجاوز حدود الجلسة أو إبقاءها متصلة بعد انتهاء الحصة.

لا يثبت الدفتر مكتبة datasets لأنها غير مستخدمة في الاستدلال. يثبت PyArrow 23.0.1 لتجنب تعارض cuDF.

بعد انتهاء التثبيت، اختر Runtime → Restart session مرة واحدة لتفريغ أي مكتبات قديمة من الذاكرة. بعد إعادة التشغيل، شغّل GPU PREFLIGHT ثم خلية فحص المكتبات. لا تعِد تشغيل خلية التثبيت."""),
    code(preflight),
    code(setup),
    code(dependency_check),
    code('from pathlib import Path\n\nmatches = sorted(Path("/kaggle/input").rglob("zero-studio-job-*.zip"))\nif not matches:\n    raise FileNotFoundError(\n        "لم أعثر على ملف المهمة. أضف ملف ZIP عبر Input → Upload / Add Input."\n    )\nif len(matches) > 1:\n    print("ملفات مهام متعددة:", *[str(p) for p in matches], sep="\\n")\n    raise RuntimeError("اترك ملف مهمة واحدًا فقط مضافًا إلى هذا الدفتر.")\nJOB_ZIP_PATH = matches[0]\nprint("المهمة:", JOB_ZIP_PATH.name)'),
    code("%%writefile /kaggle/working/zero_compute.py\n" + RUNNER),
    code('from pathlib import Path\nfrom zero_compute import run_job\n\nGPU_PREFLIGHT_OK = False  # Change to True only after reviewing the GPU report.\nif GPU_PREFLIGHT_OK is not True:\n    raise RuntimeError("توقف آمن: راجع تقرير GPU أولًا. بعد التأكد من ملاءمة البطاقة، غيّر GPU_PREFLIGHT_OK إلى True ثم أعد تشغيل هذه الخلية.")\n\nOUTPUT_DIR = Path("/kaggle/working/zero-studio-output")\nRESULT_ZIP, RESULT_MANIFEST = run_job(JOB_ZIP_PATH, OUTPUT_DIR)\nprint("اكتملت المهمة:", RESULT_MANIFEST["jobId"])\nprint("النموذج:", RESULT_MANIFEST["model"]["id"])\nprint("الجهاز:", RESULT_MANIFEST["environment"].get("gpuName"))\nprint("زمن التوليد:", RESULT_MANIFEST["metrics"]["elapsedSeconds"], "ثانية")\nprint("ملف النتائج:", RESULT_ZIP)'),
    code('from IPython.display import FileLink, display\ndisplay(FileLink(str(RESULT_ZIP)))')
]
colab_cells = [
    md("""# ZERO STUDIO — Google Colab GPU Runner

هذا الدفتر ينفّذ مهمة واحدة صادرة من ZERO STUDIO داخل جلسة Colab تفاعلية.

**طريقة الاختبار:**
1. اختر GPU من Runtime → Change runtime type.
2. شغّل خلية GPU PREFLIGHT أولًا لمعاينة نوع البطاقة والذاكرة.
3. تأكد من توفر GPU قبل تثبيت الحزم أو تنزيل الأوزان.
4. ارفع ملف ZIP المهمة عندما تطلب الخلية ذلك.
5. شغّل الخلايا بالترتيب حتى تنزيل ZIP النتيجة.

نوع GPU ومدة الجلسة يحددهما Colab وقد يتغيران. هذا الدفتر لا ينشئ خادمًا دائمًا ولا يحاول إبقاء الجلسة متصلة.

يثبت الدفتر datasets 4.1.1 لتلبية اعتماد torchtune، مع Hugging Face Hub 2.x وPyArrow 23.0.1 المتوافق مع شرط cuDF. كما يضبط fsspec وفق متطلبات datasets 4.1.1.

بعد انتهاء التثبيت، اختر Runtime → Restart session مرة واحدة لتفريغ أي مكتبات قديمة من الذاكرة. بعد إعادة التشغيل، شغّل GPU PREFLIGHT ثم خلية فحص المكتبات. لا تعِد تشغيل خلية التثبيت."""),
    code(preflight),
    code(setup),
    code(dependency_check),
    code('from google.colab import files\nfrom pathlib import Path\n\nuploaded = files.upload()\njob_files = [name for name in uploaded if name.startswith("zero-studio-job-") and name.endswith(".zip")]\nif len(job_files) != 1:\n    raise RuntimeError("ارفع ملف ZIP واحدًا فقط صادرًا من ZERO STUDIO.")\nJOB_ZIP_PATH = Path("/content") / job_files[0]\nprint("المهمة:", JOB_ZIP_PATH.name)'),
    code("%%writefile /content/zero_compute.py\n" + RUNNER),
    code('from pathlib import Path\nfrom zero_compute import run_job\n\nGPU_PREFLIGHT_OK = False  # Change to True only after reviewing the GPU report.\nif GPU_PREFLIGHT_OK is not True:\n    raise RuntimeError("توقف آمن: راجع تقرير GPU أولًا. بعد التأكد من ملاءمة البطاقة، غيّر GPU_PREFLIGHT_OK إلى True ثم أعد تشغيل هذه الخلية.")\n\nOUTPUT_DIR = Path("/content/zero-studio-output")\nRESULT_ZIP, RESULT_MANIFEST = run_job(JOB_ZIP_PATH, OUTPUT_DIR)\nprint("اكتملت المهمة:", RESULT_MANIFEST["jobId"])\nprint("النموذج:", RESULT_MANIFEST["model"]["id"])\nprint("الجهاز:", RESULT_MANIFEST["environment"].get("gpuName"))\nprint("زمن التوليد:", RESULT_MANIFEST["metrics"]["elapsedSeconds"], "ثانية")\nprint("ملف النتائج:", RESULT_ZIP)'),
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
