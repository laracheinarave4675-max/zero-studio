# Notebook operations

These are portable ZIP runners for ZERO STUDIO. Keep each session interactive and short-lived.

- `zero_studio_kaggle.ipynb`: attach the downloaded job ZIP as a private Kaggle Dataset, then add it via Notebook → Add Input.
- `zero_studio_colab.ipynb`: upload the downloaded job ZIP in the notebook prompt.
- Both use the shared runner at `compute/zero_compute.py` (embedded into each notebook at build time).
- `datasets==4.1.1` is retained for Colab's preinstalled `torchtune`; this version accepts Hugging Face Hub 2.x and PyArrow 23. `fsspec` is capped at `2025.9.0` per its requirement. PyArrow is pinned to `23.0.1` for cuDF's `<24` requirement.
- Both return a `zero-studio-result-<job-id>.zip` file. Import that ZIP in ZERO STUDIO to verify and save its media output.

Do not add API keys, tokens, or passwords to the notebooks. These notebooks do not create an always-on worker, keep a session alive, or switch to paid compute.

After installation, restart the notebook session once before running the dependency check so Python releases any previously imported PyArrow modules.

Notebook JSON, runner synchronization, and dependency resolution are checked by `.github/workflows/zero-compute-tests.yml`.
