# Notebook operations

These are portable ZIP runners for ZERO STUDIO. Keep each session interactive and short-lived.

- `zero_studio_kaggle.ipynb`: attach the downloaded job ZIP as a private Kaggle Dataset, then add it via Notebook → Add Input.
- `zero_studio_colab.ipynb`: upload the downloaded job ZIP in the notebook prompt.
- Both use the shared runner at `compute/zero_compute.py` (embedded into each notebook at build time).
- ZERO STUDIO's Python packages install into an isolated virtual environment with `system_site_packages=True`. It reuses the host PyTorch/CUDA/cuDF stack, dynamically pins those packages, and never uninstalls or upgrades them. The venv reuses host pip (`with_pip=False`) instead of invoking Colab's failing `ensurepip` bootstrap. `datasets==4.1.1` satisfies the preinstalled `torchtune`; `pyarrow==23.0.1` satisfies cuDF's `<24` requirement; `fsspec` is capped at `2025.9.0`.
- Both return a `zero-studio-result-<job-id>.zip` file. Import that ZIP in ZERO STUDIO to verify and save its media output.

Do not add API keys, tokens, or passwords to the notebooks. These notebooks do not create an always-on worker, keep a session alive, or switch to paid compute.

No kernel restart is required: the notebook prepends the isolated environment's site-packages path before importing the ZERO STUDIO libraries.

Notebook JSON, runner synchronization, and dependency resolution are checked by `.github/workflows/zero-compute-tests.yml`.
