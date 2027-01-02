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

setup = "import importlib.metadata as importlib_metadata\nimport json\nimport re\nimport shutil\nimport subprocess\nimport sys\nimport venv\nfrom pathlib import Path\n\nBASE_DIR = Path(\"/kaggle/working\") if Path(\"/kaggle/working\").is_dir() else Path(\"/content\")\nENV_DIR = BASE_DIR / \"zero-studio-runtime-env\"\nCONSTRAINTS_FILE = BASE_DIR / \"zero-studio-runtime-constraints.txt\"\nBASELINE_FILE = BASE_DIR / \"zero-studio-runtime-baseline.json\"\n\n# Keep the host GPU stack intact. ZERO STUDIO packages go into an isolated\n# environment that can still import Colab/Kaggle's preinstalled PyTorch.\nPROTECTED_EXACT = {\n    \"torch\", \"torchvision\", \"torchaudio\", \"torchcodec\", \"torchao\", \"triton\",\n    \"cuda-toolkit\", \"cuda-bindings\", \"cuda-pathfinder\", \"cudf\", \"cupy\", \"rmm\",\n}\nPROTECTED_PREFIXES = (\"nvidia-\", \"cudf-\", \"libcudf-\", \"pylibcudf-\", \"rapids-\")\n\nbaseline = {}\nconstraints = []\nfor dist in importlib_metadata.distributions():\n    raw_name = dist.metadata.get(\"Name\", \"\")\n    if not raw_name:\n        continue\n    normalized = re.sub(r\"[-_.]+\", \"-\", raw_name).lower()\n    if normalized in PROTECTED_EXACT or normalized.startswith(PROTECTED_PREFIXES):\n        baseline[normalized] = dist.version\n        constraints.append(f\"{raw_name}=={dist.version}\")\n\nif \"torch\" not in baseline:\n    raise RuntimeError(\"لم أعثر على PyTorch المثبت مسبقًا في جلسة GPU؛ لن أثبّت نسخة Torch أو CUDA جديدة.\")\n\nBASELINE_FILE.write_text(\n    json.dumps({\"protected\": baseline, \"python\": sys.version}, ensure_ascii=False, indent=2),\n    encoding=\"utf-8\",\n)\nCONSTRAINTS_FILE.write_text(\"\\n\".join(sorted(set(constraints))) + \"\\n\", encoding=\"utf-8\")\n\n# Rebuild only the isolated environment; system Colab/Kaggle packages are untouched.\n# Reuse host pip via system_site_packages; Colab's ensurepip bootstrap can fail.\nif ENV_DIR.exists():\n    shutil.rmtree(ENV_DIR)\nvenv.EnvBuilder(with_pip=False, system_site_packages=True).create(ENV_DIR)\nENV_PYTHON = ENV_DIR / \"bin\" / \"python\"\n\nhost_torch = importlib_metadata.version(\"torch\")\nvenv_torch = subprocess.check_output(\n    [str(ENV_PYTHON), \"-c\", \"import importlib.metadata as m; print(m.version('torch'))\"],\n    text=True,\n).strip()\nif venv_torch != host_torch:\n    raise RuntimeError(\n        f\"البيئة المعزولة لا ترى PyTorch الأصلي: host={host_torch}, venv={venv_torch}\"\n    )\n\npackages = [\n    \"datasets==4.1.1\",\n    \"pyarrow==23.0.1\",\n    \"fsspec[http]>=2023.1.0,<=2025.9.0\",\n    \"diffusers==0.44.0\",\n    \"transformers==5.27.1\",\n    \"huggingface_hub>=2.4.0,<3.0\",\n    \"accelerate>=1.1.0\",\n    \"safetensors>=0.8.0\",\n    \"peft>=0.22.0\",\n    \"imageio\",\n    \"imageio-ffmpeg\",\n]\ncommand = [\n    str(ENV_PYTHON), \"-m\", \"pip\", \"install\",\n    \"--disable-pip-version-check\",\n    \"--upgrade-strategy\", \"only-if-needed\",\n    \"--constraint\", str(CONSTRAINTS_FILE),\n    *packages,\n]\nprint(\"Installing ZERO STUDIO into an isolated environment…\")\nprint(\"Protected host PyTorch:\", host_torch)\nprint(\"Protected GPU packages:\", len(baseline))\nsubprocess.run(command, check=True)\n\nZERO_STUDIO_SITE_PACKAGES = subprocess.check_output(\n    [str(ENV_PYTHON), \"-c\", \"import sysconfig; print(sysconfig.get_paths()['purelib'])\"],\n    text=True,\n).strip()\nif not Path(ZERO_STUDIO_SITE_PACKAGES).is_dir():\n    raise RuntimeError(\"لم يتم إنشاء مجلد مكتبات ZERO STUDIO المعزول.\")\nprint(\"ZERO STUDIO isolated environment:\", ENV_DIR)\nprint(\"Host GPU stack was not uninstalled or upgraded.\")\n"
dependency_check = "import importlib.metadata as importlib_metadata\nimport json\nimport sys\nfrom pathlib import Path\nfrom packaging.requirements import Requirement\nfrom packaging.version import Version\n\n# Load ZERO STUDIO's isolated libraries ahead of the system environment.\nif ZERO_STUDIO_SITE_PACKAGES not in sys.path:\n    sys.path.insert(0, ZERO_STUDIO_SITE_PACKAGES)\n\nimport accelerate\nimport datasets\nimport diffusers\nimport fsspec\nimport huggingface_hub\nimport peft\nimport pyarrow\nimport torch\nimport transformers\n\nBASE_DIR = Path(\"/kaggle/working\") if Path(\"/kaggle/working\").is_dir() else Path(\"/content\")\nBASELINE = json.loads(\n    (BASE_DIR / \"zero-studio-runtime-baseline.json\").read_text(encoding=\"utf-8\")\n)\nBASE_PROTECTED = BASELINE[\"protected\"]\n\nprint(\"ZERO STUDIO — ISOLATED DEPENDENCY CHECK\")\nprint(\"Python:\", sys.version.split()[0])\nprint(\"Host PyTorch:\", torch.__version__)\nprint(\"Accelerate:\", accelerate.__version__)\nprint(\"Datasets:\", datasets.__version__)\nprint(\"Diffusers:\", diffusers.__version__)\nprint(\"PEFT:\", peft.__version__)\nprint(\"Hugging Face Hub:\", huggingface_hub.__version__)\nprint(\"PyArrow:\", pyarrow.__version__)\nprint(\"fsspec:\", fsspec.__version__)\nprint(\"Transformers:\", transformers.__version__)\n\n# Prove the preinstalled Colab/Kaggle GPU stack is unchanged.\nfor package_name, original_version in BASE_PROTECTED.items():\n    current_version = importlib_metadata.version(package_name)\n    assert current_version == original_version, (\n        f\"Host GPU package changed: {package_name} {original_version} -> {current_version}\"\n    )\nassert torch.cuda.is_available(), \"CUDA became unavailable after isolated installation\"\n\nassert datasets.__version__ == \"4.1.1\", \"Expected datasets 4.1.1\"\nassert diffusers.__version__ == \"0.44.0\", \"Expected diffusers 0.44.0\"\nassert transformers.__version__ == \"5.27.1\", \"Expected transformers 5.27.1\"\nassert pyarrow.__version__ == \"23.0.1\", \"Expected PyArrow 23.0.1\"\nassert Version(fsspec.__version__) <= Version(\"2025.9.0\"), \"Unexpected fsspec version\"\nassert Version(accelerate.__version__) >= Version(\"1.1.0\"), \"Accelerate is too old\"\nassert Version(peft.__version__) >= Version(\"0.22.0\"), \"PEFT is too old\"\nassert Version(torch.__version__.split(\"+\")[0]) >= Version(\"2.6.0\"), \"PyTorch is too old\"\nhub_version = Version(huggingface_hub.__version__)\nassert Version(\"2.4.0\") <= hub_version < Version(\"3.0.0\"), \"Incompatible Hugging Face Hub\"\n\ncudf_checks = []\nfor package_name in (\"cudf-cu13\", \"cudf-cu12\"):\n    try:\n        cudf_dist = importlib_metadata.distribution(package_name)\n    except importlib_metadata.PackageNotFoundError:\n        continue\n    for raw_requirement in cudf_dist.requires or []:\n        requirement = Requirement(raw_requirement)\n        if requirement.name.lower() == \"pyarrow\":\n            assert Version(pyarrow.__version__) in requirement.specifier, (\n                f\"{package_name} requires {requirement}, got PyArrow {pyarrow.__version__}\"\n            )\n            cudf_checks.append(f\"{package_name}: {requirement}\")\nfor item in cudf_checks:\n    print(\"cuDF compatibility:\", item)\nif not cudf_checks:\n    print(\"No cuDF distribution metadata detected; PyArrow remains pinned to 23.0.1.\")\n\nfrom huggingface_hub import HfApi, snapshot_download\nfrom diffusers import ZImagePipeline\n\nprint(\"ZImagePipeline import: OK\")\nprint(\"Host PyTorch/CUDA preserved: OK\")\nprint(\"ZERO STUDIO isolated dependency check: OK\")\n"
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

تُثبّت مكتبات ZERO STUDIO داخل بيئة Python افتراضية معزولة تستخدم PyTorch/CUDA الموجودين مسبقًا دون استبدالهما. تشمل البيئة datasets 4.1.1 وPyArrow 23.0.1 لتلبية اعتماد Torchtune وشرط cuDF.

لا يحتاج هذا المسار إلى إعادة تشغيل الجلسة بعد التثبيت؛ خلية الفحص تضيف مكتبات البيئة المعزولة تلقائيًا."""),
    code(preflight),
    code(setup),
    code(dependency_check),
    code('from pathlib import Path\n\nmatches = sorted(Path("/kaggle/input").rglob("zero-studio-job-*.zip"))\nif not matches:\n    raise FileNotFoundError(\n        "لم أعثر على ملف المهمة. أضف ملف ZIP عبر Input → Upload / Add Input."\n    )\nif len(matches) > 1:\n    print("ملفات مهام متعددة:", *[str(p) for p in matches], sep="\\n")\n    raise RuntimeError("اترك ملف مهمة واحدًا فقط مضافًا إلى هذا الدفتر.")\nJOB_ZIP_PATH = matches[0]\nprint("المهمة:", JOB_ZIP_PATH.name)'),
    code("%%writefile /kaggle/working/zero_compute.py\n" + RUNNER),
    code("import torch\nfrom pathlib import Path\nfrom zero_compute import run_job\n\nif not torch.cuda.is_available() or torch.cuda.device_count() < 1:\n    raise RuntimeError(\"لا توجد بطاقة CUDA متاحة. أوقفنا المهمة قبل تحميل النموذج.\")\n\ngpu = torch.cuda.get_device_properties(0)\nfree_bytes, total_bytes = torch.cuda.mem_get_info(0)\nfree_gib = free_bytes / (1024 ** 3)\ntotal_gib = total_bytes / (1024 ** 3)\n\nprint(\"ZERO STUDIO — FINAL GPU GATE\")\nprint(\"GPU:\", gpu.name)\nprint(f\"VRAM: {free_gib:.2f} GiB free / {total_gib:.2f} GiB total\")\n\nif total_gib < 12 or free_gib < 8:\n    raise RuntimeError(\n        \"ذاكرة GPU المتاحة أقل من الحد الآمن لاختبار Z-Anime بدقة 512. \"\n        \"لم نحمّل النموذج ولم نبدأ التوليد.\"\n    )\n\nOUTPUT_DIR = Path(\"/kaggle/working/zero-studio-output\") if Path(\"/kaggle/working\").is_dir() else Path(\"/content/zero-studio-output\")\nRESULT_ZIP, RESULT_MANIFEST = run_job(JOB_ZIP_PATH, OUTPUT_DIR)\nprint(\"اكتملت المهمة:\", RESULT_MANIFEST[\"jobId\"])\nprint(\"النموذج:\", RESULT_MANIFEST[\"model\"][\"id\"])\nprint(\"الجهاز:\", RESULT_MANIFEST[\"environment\"].get(\"gpuName\"))\nprint(\"زمن التوليد:\", RESULT_MANIFEST[\"metrics\"][\"elapsedSeconds\"], \"ثانية\")\nprint(\"ملف النتائج:\", RESULT_ZIP)\n"),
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

تُثبّت مكتبات ZERO STUDIO داخل بيئة Python افتراضية معزولة تستخدم PyTorch/CUDA الموجودين مسبقًا دون استبدالهما. تشمل البيئة datasets 4.1.1 وPyArrow 23.0.1 لتلبية اعتماد Torchtune وشرط cuDF.

لا يحتاج هذا المسار إلى إعادة تشغيل الجلسة بعد التثبيت؛ خلية الفحص تضيف مكتبات البيئة المعزولة تلقائيًا."""),
    code(preflight),
    code(setup),
    code(dependency_check),
    code('from google.colab import files\nfrom pathlib import Path\n\nuploaded = files.upload()\njob_files = [name for name in uploaded if name.startswith("zero-studio-job-") and name.endswith(".zip")]\nif len(job_files) != 1:\n    raise RuntimeError("ارفع ملف ZIP واحدًا فقط صادرًا من ZERO STUDIO.")\nJOB_ZIP_PATH = Path("/content") / job_files[0]\nprint("المهمة:", JOB_ZIP_PATH.name)'),
    code("%%writefile /content/zero_compute.py\n" + RUNNER),
    code("import torch\nfrom pathlib import Path\nfrom zero_compute import run_job\n\nif not torch.cuda.is_available() or torch.cuda.device_count() < 1:\n    raise RuntimeError(\"لا توجد بطاقة CUDA متاحة. أوقفنا المهمة قبل تحميل النموذج.\")\n\ngpu = torch.cuda.get_device_properties(0)\nfree_bytes, total_bytes = torch.cuda.mem_get_info(0)\nfree_gib = free_bytes / (1024 ** 3)\ntotal_gib = total_bytes / (1024 ** 3)\n\nprint(\"ZERO STUDIO — FINAL GPU GATE\")\nprint(\"GPU:\", gpu.name)\nprint(f\"VRAM: {free_gib:.2f} GiB free / {total_gib:.2f} GiB total\")\n\nif total_gib < 12 or free_gib < 8:\n    raise RuntimeError(\n        \"ذاكرة GPU المتاحة أقل من الحد الآمن لاختبار Z-Anime بدقة 512. \"\n        \"لم نحمّل النموذج ولم نبدأ التوليد.\"\n    )\n\nOUTPUT_DIR = Path(\"/content/zero-studio-output\")\nRESULT_ZIP, RESULT_MANIFEST = run_job(JOB_ZIP_PATH, OUTPUT_DIR)\nprint(\"اكتملت المهمة:\", RESULT_MANIFEST[\"jobId\"])\nprint(\"النموذج:\", RESULT_MANIFEST[\"model\"][\"id\"])\nprint(\"الجهاز:\", RESULT_MANIFEST[\"environment\"].get(\"gpuName\"))\nprint(\"زمن التوليد:\", RESULT_MANIFEST[\"metrics\"][\"elapsedSeconds\"], \"ثانية\")\nprint(\"ملف النتائج:\", RESULT_ZIP)\n"),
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
