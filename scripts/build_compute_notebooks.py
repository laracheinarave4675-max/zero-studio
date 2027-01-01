#!/usr/bin/env python3
"""Rebuild the committed Kaggle and Colab notebooks from compute/zero_compute.py."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RUNNER = (ROOT / "compute" / "zero_compute.py").read_text(encoding="utf-8")

def lines(value):
    parts = value.splitlines(keepends=True)
    return parts if parts else [""]

def md(value):
    return {"cell_type": "markdown", "metadata": {}, "source": lines(value)}

def code(value):
    return {"cell_type": "code", "execution_count": None, "metadata": {}, "outputs": [], "source": lines(value)}

setup = '%pip install -q "diffusers==0.44.0" "transformers==5.27.1" "accelerate>=1.1.0" "safetensors>=0.8.0" "peft>=0.22.0" huggingface_hub imageio imageio-ffmpeg'
kaggle_cells = [
    md("# ZERO STUDIO — Kaggle GPU Runner\n\nفعّل GPU وInternet من إعدادات الدفتر. ارفع ملف ZERO STUDIO ZIP كـ Dataset خاصة وأضفه عبر Add Input. الحصة ونوع الجهاز يحددهما Kaggle وقد يتغيران."),
    code(setup),
    code('from pathlib import Path\nmatches = sorted(Path("/kaggle/input").rglob("zero-studio-job-*.zip"))\nif len(matches) != 1:\n    raise RuntimeError("أضف ملف مهمة ZIP واحدًا فقط من Add Input.")\nJOB_ZIP_PATH = matches[0]\nprint(JOB_ZIP_PATH)'),
    code("%%writefile /kaggle/working/zero_compute.py\\n" + RUNNER),
    code('from pathlib import Path\nfrom zero_compute import run_job\nRESULT_ZIP, RESULT_MANIFEST = run_job(JOB_ZIP_PATH, Path("/kaggle/working/zero-studio-output"))\nprint(RESULT_ZIP)'),
    code('from IPython.display import FileLink, display\ndisplay(FileLink(str(RESULT_ZIP)))')
]
colab_cells = [
    md("# ZERO STUDIO — Google Colab GPU Runner\n\nاختر GPU من Runtime → Change runtime type، ثم ارفع ZIP المهمة وشغّل الخلايا بالترتيب. Colab جلسة تفاعلية مؤقتة وليست خادمًا دائمًا."),
    code(setup),
    code('from google.colab import files\nfrom pathlib import Path\nuploaded = files.upload()\njobs = [name for name in uploaded if name.startswith("zero-studio-job-") and name.endswith(".zip")]\nif len(jobs) != 1:\n    raise RuntimeError("ارفع ملف مهمة ZIP واحدًا فقط.")\nJOB_ZIP_PATH = Path("/content") / jobs[0]'),
    code("%%writefile /content/zero_compute.py\\n" + RUNNER),
    code('from pathlib import Path\nfrom zero_compute import run_job\nRESULT_ZIP, RESULT_MANIFEST = run_job(JOB_ZIP_PATH, Path("/content/zero-studio-output"))\nprint(RESULT_ZIP)'),
    code('from google.colab import files\nfiles.download(str(RESULT_ZIP))')
]
def make(cells, metadata):
    return {"cells": cells, "metadata": {"kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"}, "language_info": {"name": "python", "version": "3"}, **metadata}, "nbformat": 4, "nbformat_minor": 5}

(ROOT / "notebooks").mkdir(exist_ok=True)
(ROOT / "notebooks" / "zero_studio_kaggle.ipynb").write_text(json.dumps(make(kaggle_cells, {"kaggle": {"accelerator": "gpu", "isGpuEnabled": True, "isTpuEnabled": False, "isInternetEnabled": True}}), ensure_ascii=False, indent=2), encoding="utf-8")
(ROOT / "notebooks" / "zero_studio_colab.ipynb").write_text(json.dumps(make(colab_cells, {"colab": {"name": "ZERO_STUDIO_Colab.ipynb", "provenance": []}, "accelerator": "GPU"}), ensure_ascii=False, indent=2), encoding="utf-8")
print("Rebuilt both notebooks.")
