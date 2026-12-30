# ZERO STUDIO M1 patch upload

This branch is an isolated preview branch:
`feat/anime-studio-m1`

To apply the prepared migration archive, upload the exact file
`zero-studio-anime-migration.zip`
to the repository root on this branch:

https://github.com/laracheinarave4675-max/zero-studio/tree/feat/anime-studio-m1

The GitHub Actions workflow at `.github/workflows/apply-anime-m1.yml` will then:
1. Validate the required archive paths and reject unsafe paths.
2. Extract the patch and copy the application, documentation, and test files.
3. Run Node syntax checks, the 7 core tests, and `git diff --check`.
4. Commit the complete patch to this same branch.

The Vercel project is linked to this repository. A successful branch update should create a Vercel Preview deployment. Production is intentionally not changed.

Important limitations of M1:
- Image generation through Z-Anime is not connected yet; its UI remains disabled pending a verified free inference host.
- AnimeGen I2V integration is implemented against a public shared Hugging Face Space, but a live request and Android browser run are not yet acceptance-tested.
- Legacy vector source files remain in Git temporarily for rollback; the new app entry point no longer loads the vector workspace. Remove those files only after device acceptance.
