# Webdev Runs Report

A static browser for the run archive exported by `webdev-llm-eval`. The report source and archive share this repository. The generated `dist/` directory can be opened from disk or served by any static host.

## Build and browse

Run `python3 report.py build` and open `dist/index.html`. Explore by prompt revision, agent, model, variant, provider, and outcome. Select two runs to compare them. The URL preserves filters and the selected runs.

`python3 report.py build --ref report-import` previews a pending import when the evaluator has fetched a configured origin but has yet to push the imported runs. The build reads reviews from the selected ref along with its run records.

## Import a review

Open a run, expand **Write a human review**, score all four criteria, and download the review. Run `python3 report.py import-review /path/to/review.json`, then rebuild. Commit the new file in `archive/reviews/` to publish it with the report. The site uses each reviewer's newest submission in the run's human average. Imported files preserve all submissions and are safe to import again.

## Model catalog

`models.json` optionally maps a provider and its exact model ID to `model_family`, `model_variant`, `quantization`, or `hardware`. Use the alias the evaluator recorded, even when it includes slashes. Recorded values take precedence. Use `hardware` for an alias only if the alias identifies a consistent hardware profile. Unknown variants are shown under their recorded model ID.

## Run archive

The evaluator's **Sync report** imports finalized runs. With no Git origin, it fast-forwards a clean local `main`. With an origin, it first fetches `origin/main` and stages new exports on the local `report-import` branch. **Sync & push** publishes those exports to `origin/main` when the remote permits it. Reviews and site changes can be committed through the report repository's normal Git workflow.

An artifact is complete when the evaluator finished and found `workspace/index.html`. Screenshots show what an offline browser loaded, including missing content when a page relies on external scripts. Human reviews can assess functionality and stability. Older runs may have an unknown prompt revision, missing thumbnails, or incomplete turn telemetry.
