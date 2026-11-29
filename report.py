#!/usr/bin/env python3
"""Build the static evaluation report and import human reviews."""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import re
import shutil
import subprocess
import tarfile
import tempfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
RUN_ID = re.compile(r"(?:[0-9a-f]{32}|legacy-[0-9a-f]{64})\Z")
CRITERIA = ("requirements", "behavior", "appearance", "stability")


def git(*args: str) -> bytes:
    command = subprocess.run(["git", "-C", str(ROOT), *args], capture_output=True, check=True)
    return command.stdout


def checked_review(data: object) -> dict:
    if not isinstance(data, dict) or data.get("rubric_version") != 1:
        raise ValueError("A review must use rubric version 1")
    run_id, reviewer, scores = (data.get(key) for key in ("run_id", "reviewer", "scores"))
    if not isinstance(run_id, str) or not RUN_ID.fullmatch(run_id):
        raise ValueError("Invalid run ID")
    if not isinstance(reviewer, str) or not reviewer.strip() or len(reviewer) > 80 or not reviewer.isprintable():
        raise ValueError("Enter a reviewer name of 1 to 80 printable characters")
    if not isinstance(scores, dict) or set(scores) != set(CRITERIA):
        raise ValueError("Score all four rubric criteria")
    if any(type(score) is not int or not 1 <= score <= 5 for score in scores.values()):
        raise ValueError("Each score must be an integer from 1 to 5")
    note = data.get("note", "")
    if not isinstance(note, str) or len(note) > 4000:
        raise ValueError("Review notes can contain at most 4,000 characters")
    raw_date = data.get("created_at")
    if not isinstance(raw_date, str):
        raise ValueError("A review requires a timestamp")
    date = datetime.fromisoformat(raw_date)
    if date.tzinfo is None:
        raise ValueError("A review timestamp requires a time zone")
    return {
        "rubric_version": 1, "run_id": run_id, "reviewer": reviewer.strip(), "scores": scores,
        "note": note.strip(), "created_at": date.astimezone(timezone.utc).isoformat(timespec="microseconds"),
    }


def json_text(data: object) -> str:
    return json.dumps(data, ensure_ascii=True, sort_keys=True, allow_nan=False)


def import_review(source: Path) -> None:
    if source.stat().st_size > 32 * 1024:
        raise ValueError("Review file exceeds 32 KiB")
    review = checked_review(json.loads(source.read_text(encoding="utf-8")))
    run_id = review["run_id"]
    if not (ROOT / "archive" / "runs" / run_id / "run.json").is_file():
        raise ValueError("This review refers to a run absent from the checked-out archive")
    content = (json_text(review) + "\n").encode()
    digest = hashlib.sha256(content).hexdigest()
    folder = ROOT / "archive" / "reviews" / run_id
    folder.mkdir(exist_ok=True, parents=True)
    path = folder / f"{digest}.json"
    try:
        with path.open("xb") as handle:
            handle.write(content)
    except FileExistsError:
        if path.read_bytes() != content:
            raise ValueError("Conflicting review file") from None
        print(f"Review already imported at {path.relative_to(ROOT)}")
    else:
        print(f"Imported review at {path.relative_to(ROOT)}")


def archive_files(root: Path):
    for entry in sorted(root.rglob("*")):
        if entry.is_file() and not entry.is_symlink() and entry.resolve().is_relative_to(root.resolve()):
            yield entry.relative_to(root).as_posix(), entry.read_bytes()


def committed_files(ref: str):
    revision = git("rev-parse", "--verify", "--end-of-options", f"{ref}^{{commit}}").decode().strip()
    content = git("archive", "--format=tar", revision, "archive")
    with tarfile.open(fileobj=io.BytesIO(content)) as archive:
        for entry in archive:
            if entry.isfile():
                handle = archive.extractfile(entry)
                if handle:
                    with handle:
                        yield entry.name.removeprefix("archive/"), handle.read()


def _model_metadata(run: dict, catalog: dict) -> dict:
    entry = catalog.get(run.get("provider"), {}).get(run.get("model"), {})
    return {key: run.get(key) or entry.get(key) for key in ("model_family", "model_variant", "quantization", "hardware")}


def build(output: Path, ref: str | None) -> None:
    catalog = json.loads((ROOT / "models.json").read_text(encoding="utf-8"))
    files = committed_files(ref) if ref else archive_files(ROOT / "archive")
    payloads: dict[str, dict[str, bytes]] = {}
    reviews: dict[str, dict[str, dict]] = {}
    for relative, content in files:
        parts = relative.split("/")
        if len(parts) != 3 or not RUN_ID.fullmatch(parts[1]):
            continue
        kind, run_id, name = parts
        if kind == "runs" and name in ("run.json", "thumbnail.png", "prompt.txt", "transcript.txt"):
            payloads.setdefault(run_id, {})[name] = content
        elif kind == "reviews" and name.endswith(".json"):
            review = checked_review(json.loads(content))
            if review["run_id"] != run_id:
                raise ValueError(f"Review is in the wrong run directory: {relative}")
            by_reviewer = reviews.setdefault(run_id, {})
            reviewer = review["reviewer"].casefold()
            earlier = by_reviewer.get(reviewer)
            if earlier is None or (review["created_at"], json_text(review)) > (earlier["created_at"], json_text(earlier)):
                by_reviewer[reviewer] = review

    # Stage a complete build before updating the local output.
    with tempfile.TemporaryDirectory(prefix=".report-build-", dir=output.parent) as tmp:
        site = Path(tmp) / "site"
        shutil.copytree(ROOT / "site", site)
        (site / "runs").mkdir()
        summaries = []
        for run_id, files_for_run in sorted(payloads.items()):
            if "run.json" not in files_for_run:
                continue
            record = json.loads(files_for_run["run.json"])
            if record.get("schema_version") != 1 or record.get("id") != run_id:
                raise ValueError(f"Unsupported or inconsistent run record: {run_id}")
            record.update(_model_metadata(record, catalog))
            rating_list = sorted(reviews.get(run_id, {}).values(), key=lambda review: review["reviewer"].casefold())
            scores = [score for review in rating_list for score in review["scores"].values()]
            summary = {key: value for key, value in record.items() if key != "telemetry"}
            summary["score"] = sum(scores) / len(scores) if scores else None
            summary["review_count"] = len(rating_list)
            summary["thumbnail"] = "thumbnail.png" in files_for_run
            if summary["thumbnail"]:
                (site / "runs" / f"{run_id}.png").write_bytes(files_for_run["thumbnail.png"])
            summaries.append(summary)
            details = {
                "telemetry": record.get("telemetry", {}), "reviews": rating_list,
                "prompt": files_for_run["prompt.txt"].decode() if "prompt.txt" in files_for_run else None,
                "transcript": files_for_run["transcript.txt"].decode() if "transcript.txt" in files_for_run else None,
            }
            detail_script = f"window.reportDetails[{json_text(run_id)}] = {json_text(details)};\n"
            (site / "runs" / f"{run_id}.js").write_text(detail_script, encoding="utf-8")
        (site / "runs.js").write_text(f"window.reportRuns = {json_text(summaries)};\n", encoding="utf-8")
        previous = Path(tmp) / "previous"
        if output.exists():
            output.rename(previous)
        try:
            site.rename(output)
        except OSError:
            if previous.exists():
                previous.rename(output)
            raise
    print(f"Built {len(summaries)} runs at {output / 'index.html'}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    build_options = commands.add_parser("build", help="Build the local static report in dist/")
    build_options.add_argument("--ref", help="Read the archive from this Git ref rather than the checkout")
    review_options = commands.add_parser("import-review", help="Import a review downloaded from the report")
    review_options.add_argument("file", type=Path)
    args = parser.parse_args()
    try:
        if args.command == "build":
            build(ROOT / "dist", args.ref)
        else:
            import_review(args.file)
    except subprocess.CalledProcessError as exc:
        parser.exit(1, exc.stderr.decode(errors="replace"))
    except (OSError, ValueError) as exc:
        parser.exit(1, f"Report error: {exc}\n")


if __name__ == "__main__":
    main()
