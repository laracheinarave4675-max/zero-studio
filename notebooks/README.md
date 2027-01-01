# Notebook operations

These are portable ZIP runners for ZERO STUDIO. Keep each session interactive and short-lived.

- `zero_studio_kaggle.ipynb`: attach the downloaded job ZIP as a private Kaggle Dataset, then add it via Notebook → Add Input.
- `zero_studio_colab.ipynb`: upload the downloaded job ZIP in the notebook prompt.
- Both use the shared runner at `compute/zero_compute.py` (embedded into each notebook at build time).
- Both return a `zero-studio-result-<job-id>.zip` file. Import that ZIP in ZERO STUDIO to verify and save its media output.

Do not add API keys, tokens, or passwords to the notebooks. These notebooks do not create an always-on worker, keep a session alive, or switch to paid compute.

Notebook JSON and runner synchronization are checked by `.github/workflows/zero-compute-tests.yml`.
