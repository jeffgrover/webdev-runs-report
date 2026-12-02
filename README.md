# Webdev Runs Report

A static browser for the run archive exported by `webdev-llm-eval`. The report source and archive share this repository. The generated `dist/` directory can be opened from disk or served by any static host.

[View the live Webdev Runs Report →](https://jeffgrover.github.io/webdev-runs-report/)

## Build and browse

Run `python3 report.py build` and open `dist/index.html`. Explore by prompt revision, agent, model, variant, provider, and outcome. Select two runs to compare them. The URL preserves filters and the selected runs.

## GitHub Pages

GitHub Pages publishes the live report at [jeffgrover.github.io/webdev-runs-report](https://jeffgrover.github.io/webdev-runs-report/). The `Deploy report to GitHub Pages` workflow in `.github/workflows/pages.yml` runs whenever a change is pushed to `main`. It checks out the committed report code and run archive, runs `python3 report.py build` to generate `dist/`, uploads that directory as a Pages artifact, then deploys the artifact. The generated directory stays out of Git; each deployment rebuilds it from the latest committed archive, reviews, and site assets. You can also start the workflow manually from the repository's Actions tab. For the initial Pages setup, choose **GitHub Actions** under repository Settings → Pages → **Source**. GitHub shows the deployed URL in Pages settings and in the deployment workflow run.

`python3 report.py build --ref report-import` previews a pending import when the evaluator has fetched a configured origin but has yet to push the imported runs. The build reads reviews from the selected ref along with its run records.

## Reviews

Published static reports are read-only: they show each run's reviews or **No reviews yet**. To add one locally, open `show-runs` and choose **Review locally**. The TUI opens the report on a loopback-only server. Open a run, expand **Write a human review**, and score all four criteria. The run's local `index.html` appears in a sandboxed frame above the form. Saving writes the review to `archive/reviews/` and rebuilds `dist/`.

Use **Sync & push** to publish local reviews with the report archive. The site uses each reviewer's newest submission in the run's human average. For manual imports, `python3 report.py import-review /path/to/review.json` remains available; imported files preserve all submissions and are safe to import again.

## Model catalog

`models.json` optionally maps a provider and its exact model ID to `model_family`, `model_variant`, `quantization`, or `hardware`. Use the alias the evaluator recorded, even when it includes slashes. Recorded values take precedence. Use `hardware` for an alias only if the alias identifies a consistent hardware profile. Unknown variants are shown under their recorded model ID.

## Run archive

The evaluator's **Sync report** imports finalized runs, hash-verified prompt snapshots, and transcript snapshots. With no Git origin, it fast-forwards a clean local `main`. With an origin, it first fetches `origin/main` and stages new exports on the local `report-import` branch. **Sync & push** publishes new exports and locally archived reviews to `origin/main` when the remote permits it. Site changes can be committed through the report repository's normal Git workflow. A manually reviewed `transcript.report.txt` takes precedence over the raw `transcript.txt`; use `--no-transcripts` to omit transcripts from a sync.

An artifact is complete when the evaluator finished and found `workspace/index.html`. Screenshots show what an offline browser loaded, including missing content when a page relies on external scripts. Human reviews can assess functionality and stability. Older runs may have an unknown prompt revision, missing thumbnails, or incomplete turn telemetry.

## Efficiency

The Efficiency view compares completed artifacts with recorded host memory. Choose a memory pool and either peak use or the peak increase over the pre-run baseline. The charts show memory by total model size and human score by memory. The ranking uses GiB per billion total parameters and includes only runs with a count and source captured at run time. Use the hardware, context, load state, and prompt filters to compare similar setups.

Pass this checkout's `models.json` to `eval-llm --benchmark-catalog` to snapshot model settings and a sourced `parameter_count` on new runs. Each count needs an HTTPS `parameter_source` for the exact model revision. The catalog can also supply `active_parameter_count`, `runtime`, `gpu_offload`, `kv_cache`, and `provider_context_length`. `--hardware-label` and `--load-state` record the hardware and declared load state for that run.

The values are sampled host-wide estimates. Dedicated VRAM counts are aggregated within each sample across reported discrete GPUs. Other pools have separate readings, including integrated GPU memory that may overlap system RAM. Cold and warm starts answer different questions because loaded weights can already be part of the warm baseline. Historical runs and runs against non-loopback providers keep unavailable memory measurements out of the charts.
