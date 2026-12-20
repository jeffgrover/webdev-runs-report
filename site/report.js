"use strict";

const runs = Array.isArray(window.reportRuns) ? window.reportRuns : [];
const byId = new Map(runs.map(run => [run.id, run]));
const params = new URLSearchParams(location.search);
const view = document.getElementById("view");
const hero = document.getElementById("report-hero");
const wordmark = document.querySelector(".wordmark");
const exploreLink = document.getElementById("explore-link");
const compareLink = document.getElementById("compare-link");
const efficiencyLink = document.getElementById("efficiency-link");
const criteria = {
  requirements: "Prompt fulfillment", behavior: "Functional behavior", appearance: "Visual quality", stability: "Stability",
};
const selection = new Set((params.get("compare") || "").split(",").filter(id => byId.has(id)).slice(0, 2));
const number = new Intl.NumberFormat();
window.reportDetails = Object.create(null);

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function link(text, href, className = "") {
  const node = element("a", className, text);
  node.href = href;
  return node;
}

function route(changes) {
  const next = new URLSearchParams(params);
  next.delete("run");
  next.delete("view");
  if (selection.size) next.set("compare", [...selection].join(","));
  else next.delete("compare");
  for (const [key, value] of Object.entries(changes)) next.set(key, value);
  return `./index.html${next.size ? `?${next}` : ""}`;
}

function updateNavigation() {
  wordmark.href = route({});
  exploreLink.href = route({});
  compareLink.href = route({view: "compare"});
  efficiencyLink.href = route({view: "efficiency"});
  compareLink.textContent = selection.size ? `Compare (${selection.size})` : "Compare";
}

function show(value) {
  return value ?? "Unknown";
}

function formattedTime(value) {
  if (!Number.isFinite(value)) return "Unknown";
  const seconds = Math.round(value);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds % 3600 / 60);
  return `${hours ? `${hours}h ` : ""}${minutes}m ${seconds % 60}s`;
}

function formattedDate(value) {
  if (!value) return "Unknown";
  if (!/(Z|[+-]\d\d:\d\d)$/.test(value)) return `${value.replace("T", " ")} (local time)`;
  const time = new Date(value);
  return Number.isNaN(time.getTime()) ? value : time.toLocaleString();
}

function scoreLabel(run) {
  return run.score === null ? "No reviews yet" : `${run.score.toFixed(1)} / 5`;
}

function outcome(run) {
  if (run.status === "done") return run.has_index ? "Artifact complete" : "Entry page missing";
  return {error: "Error", stopped: "Stopped", cancelled: "Cancelled"}[run.status] || "Unknown";
}

function statusLabel(run) {
  const node = element("span", "run-status", outcome(run));
  node.dataset.status = run.status;
  return node;
}

function preview(run) {
  if (!run.thumbnail) return element("div", "thumb", run.has_index ? "Preview pending" : "No preview");
  const image = element("img", "thumb");
  image.src = `runs/${run.id}.png`;
  image.alt = `Browser capture from ${show(run.model)}`;
  image.width = 640;
  image.height = 360;
  image.loading = "lazy";
  return image;
}

function modelVariant(run) {
  if (run.model_variant && run.quantization && run.model_variant !== run.quantization) {
    return `${run.model_variant} · ${run.quantization}`;
  }
  return run.model_variant || run.quantization || run.model;
}

function promptLabel(run) {
  if (!run.prompt_file) return "Unknown prompt";
  return `${run.prompt_file}${run.prompt_sha256 ? ` · ${run.prompt_sha256.slice(0, 8)}` : " · revision unknown"}`;
}

function facts(values) {
  const list = element("dl", "facts");
  for (const [key, value] of values) {
    const row = element("div");
    row.append(element("dt", "", key), element("dd", "metric", show(value)));
    list.append(row);
  }
  return list;
}

function selectField(label, entries, emptyText) {
  const field = element("label", "form-field", label);
  const select = element("select");
  if (emptyText) select.add(new Option(emptyText, ""));
  for (const [id, name] of entries) select.add(new Option(name, id));
  field.append(select);
  return [field, select];
}

function toggleSelection(run, checked) {
  if (checked && selection.size < 2) selection.add(run.id);
  if (!checked) selection.delete(run.id);
  history.replaceState(null, "", route({}));
  updateNavigation();
  for (const input of view.querySelectorAll(".compare-picker input")) {
    input.checked = selection.has(input.value);
    input.disabled = selection.size === 2 && !input.checked;
  }
  for (const title of view.querySelectorAll("[data-run-link]")) {
    title.href = route({run: title.dataset.runLink});
  }
}

function runLink(run) {
  const title = link(show(run.model), route({run: run.id}));
  title.dataset.runLink = run.id;
  return title;
}

function runRow(run) {
  const row = element("li", "run");
  const identity = element("div");
  identity.append(runLink(run), element("p", "caption", `${show(run.agent)} · ${show(run.provider)}`), statusLabel(run));
  const time = element("div", "duration metric");
  time.append(element("span", "", formattedTime(run.duration_s)), element("span", "caption", "Elapsed"));
  const score = element("div", "score metric");
  score.append(element("span", "", scoreLabel(run)), element("span", "caption", "Human"));
  const check = element("input");
  check.type = "checkbox";
  check.value = run.id;
  check.checked = selection.has(run.id);
  check.disabled = selection.size === 2 && !check.checked;
  check.setAttribute("aria-label", `Compare ${show(run.model)}, ${formattedDate(run.started_at)}`);
  check.addEventListener("change", () => toggleSelection(run, check.checked));
  const picker = element("label", "compare-picker");
  picker.append(check, "Compare");
  row.append(preview(run), identity, time, score, picker);
  return row;
}

function timingChart(box, visible) {
  box.replaceChildren(element("h2", "", "Fastest completed"));
  const completed = visible.filter(run => run.status === "done" && run.has_index && Number.isFinite(run.duration_s));
  completed.sort((a, b) => a.duration_s - b.duration_s);
  box.append(element("p", "caption", completed.length ? "Elapsed wall time for runs with an entry page." : "No completed runs in this view."));
  if (!completed.length) return;
  const list = element("ol", "list");
  const longest = completed.at(-1).duration_s || 1;
  for (const run of completed.slice(0, 5)) {
    const item = element("li", "rank-item");
    const label = element("div", "rank-label");
    label.append(runLink(run), element("span", "metric", formattedTime(run.duration_s)));
    const track = element("span", "bar");
    track.setAttribute("aria-hidden", "true");
    const bar = element("span");
    bar.style.setProperty("--size", `${run.duration_s / longest * 100}%`);
    track.append(bar);
    item.append(label, track);
    list.append(item);
  }
  box.append(list);
}

function explore() {
  exploreLink.setAttribute("aria-current", "page");
  const header = element("div", "section-header");
  const count = element("p", "muted");
  count.setAttribute("aria-live", "polite");
  header.append(element("h2", "", "Explore runs"), count);
  const filterBar = element("div", "filters");
  const filters = new Map();
  const keys = [
    ["prompt", "Prompt", promptLabel], ["agent", "Agent", run => run.agent],
    ["family", "Model family", run => run.model_family || run.model], ["variant", "Model variant", modelVariant],
    ["provider", "Provider", run => run.provider], ["outcome", "Outcome", outcome],
  ];
  if (runs.some(run => run.hardware)) keys.push(["hardware", "Hardware", run => run.hardware]);
  for (const [key, label, getValue] of keys) {
    const names = [...new Set(runs.map(run => show(getValue(run))))].sort((a, b) => a.localeCompare(b));
    const [field, control] = selectField(label, names.map(name => [name, name]), "All");
    control.value = names.includes(params.get(key)) ? params.get(key) : "";
    filters.set(key, {control, getValue});
    filterBar.append(field);
  }
  const sorts = new Map([
    ["newest", (a, b) => (b.started_at || "").localeCompare(a.started_at || "")],
    ["fastest", (a, b) => (a.duration_s ?? Infinity) - (b.duration_s ?? Infinity)],
    ["highest", (a, b) => (b.score ?? -1) - (a.score ?? -1)],
  ]);
  const [field, sort] = selectField("Sort by", [["newest", "Newest"], ["fastest", "Fastest"], ["highest", "Highest human rating"]]);
  sort.value = sorts.has(params.get("sort")) ? params.get("sort") : "newest";
  filterBar.append(field);
  const layout = element("div", "explore-layout");
  const list = element("ul", "list");
  const empty = element("p", "muted");
  const results = element("div");
  results.append(list, empty);
  const timing = element("aside", "timing");
  layout.append(results, timing);
  view.append(header, filterBar, layout);
  const render = () => {
    for (const [key, {control}] of filters) {
      if (control.value) params.set(key, control.value);
      else params.delete(key);
    }
    if (sort.value === "newest") params.delete("sort");
    else params.set("sort", sort.value);
    const visible = runs.filter(run => [...filters.values()].every(
      ({control, getValue}) => !control.value || show(getValue(run)) === control.value,
    )).sort(sorts.get(sort.value));
    count.textContent = `${visible.length} of ${runs.length} runs`;
    empty.textContent = runs.length ? "No runs match these filters." : "No runs have been imported yet.";
    empty.hidden = visible.length > 0;
    list.replaceChildren(...visible.map(runRow));
    timingChart(timing, visible);
    updateNavigation();
  };
  filterBar.addEventListener("change", () => {
    render();
    history.replaceState(null, "", route({}));
  });
  render();
}

function comparison() {
  compareLink.setAttribute("aria-current", "page");
  view.classList.add("flow");
  view.append(element("h1", "detail-title", "Compare runs"));
  if (!selection.size) {
    view.append(element("p", "muted", "Select two runs in Explore to compare their results."), link("Explore runs", route({})));
    return;
  }
  const grid = element("div", "comparison");
  for (const id of selection) {
    const run = byId.get(id);
    const article = element("article", "flow");
    const title = element("h3");
    title.append(runLink(run));
    article.append(title, preview(run), facts([
      ["Prompt", promptLabel(run)], ["Agent", run.agent], ["Provider", run.provider], ["Variant", modelVariant(run)],
      ["Outcome", outcome(run)], ["Elapsed", formattedTime(run.duration_s)], ["Human rating", scoreLabel(run)],
      ["Agent context", run.context_length == null ? null : number.format(run.context_length)],
      ...benchmarkFacts(run), ...memoryPeaks(run),
    ]));
    grid.append(article);
  }
  view.append(grid);
  if (selection.size === 1) view.append(link("Select another run", route({})));
}

function renderTurns(box, telemetry) {
  const history = telemetry.turn_history || [];
  const observations = history.filter(turn => turn.turn > 0 && Number.isFinite(turn.output_tokens));
  box.append(facts([
    ["Turns", telemetry.turns == null ? null : number.format(telemetry.turns)],
    ["Input tokens", telemetry.total_input_tokens == null ? null : number.format(telemetry.total_input_tokens)],
    ["Output tokens", telemetry.total_output_tokens == null ? null : number.format(telemetry.total_output_tokens)],
  ]));
  if (!observations.length) {
    const message = Number.isSafeInteger(telemetry.turns) && telemetry.turns > 0
      ? `Per-turn data is unavailable (${number.format(telemetry.turns)} requests counted, 0 turn samples saved).`
      : "Per-turn data is unavailable.";
    box.append(element("p", "caption", message));
    return;
  }
  const ns = "http://www.w3.org/2000/svg";
  const chart = document.createElementNS(ns, "svg");
  chart.classList.add("turn-chart");
  chart.setAttribute("viewBox", "0 0 500 105");
  chart.setAttribute("role", "img");
  chart.setAttribute("aria-label", "Output token counts for recorded turns");
  const turns = Math.max(1, telemetry.turns || 0, ...observations.map(turn => turn.turn));
  const peak = Math.max(1, ...observations.map(turn => turn.output_tokens));
  for (const turn of observations) {
    const incomplete = turn.complete === false;
    const point = document.createElementNS(ns, "circle");
    point.setAttribute("cx", 5 + 490 * (turn.turn - 1) / Math.max(1, turns - 1));
    point.setAttribute("cy", 97 - 90 * turn.output_tokens / peak);
    point.setAttribute("r", "2.7");
    point.setAttribute("fill", incomplete ? "#a85b00" : "currentColor");
    const label = document.createElementNS(ns, "title");
    const reason = turn.end_reason ? ` · ${turn.end_reason.replaceAll("_", " ")}` : "";
    label.textContent = `${incomplete ? "Partial turn" : "Turn"} ${turn.turn}: ${number.format(turn.output_tokens)} output tokens${reason}`;
    point.append(label);
    chart.append(point);
  }
  box.append(chart, element("p", "caption", `Output tokens per turn · ${observations.length} of ${turns} turns recorded`));
  const incompleteCount = observations.filter(turn => turn.complete === false).length;
  if (incompleteCount) {
    box.append(element("p", "caption", `${incompleteCount} turn sample${incompleteCount === 1 ? " is" : "s are"} incomplete; plotted output counts may be partial.`));
  }
}

function reviewForm(run) {
  const container = element("details");
  container.append(element("summary", "", "Write a human review"));
  const preview = localPreviewFrame(run);
  if (preview) {
    const previewBlock = element("div", "review-preview-block");
    previewBlock.append(element("h3", "", "Rendered entry page"), preview);
    container.append(previewBlock);
  }
  const form = element("form", "review-form");
  form.append(element("p", "caption", "Scores range from 1 (missing or broken) to 5 (fully meets expectations). Use 3 for an adequate result with clear shortcomings."));
  const reviewerLabel = element("label", "form-field", "Reviewer");
  const reviewer = element("input");
  reviewer.required = true;
  reviewer.maxLength = 80;
  reviewer.autocomplete = "nickname";
  reviewerLabel.append(reviewer);
  form.append(reviewerLabel);
  const fields = element("div", "review-fields");
  const scores = new Map();
  for (const [key, label] of Object.entries(criteria)) {
    const choices = [1, 2, 3, 4, 5].map(score => [String(score), String(score)]);
    const [field, score] = selectField(label, choices, "Choose a score");
    score.required = true;
    fields.append(field);
    scores.set(key, score);
  }
  const noteLabel = element("label", "form-field", "Evidence or notes");
  const note = element("textarea");
  note.rows = 4;
  note.maxLength = 4000;
  noteLabel.append(note);
  const button = element("button", "button", "Save review locally");
  button.type = "submit";
  const help = element("p", "caption", "This review is saved to the local report archive.");
  const status = element("p", "caption review-status");
  status.setAttribute("role", "status");
  form.append(fields, noteLabel, button, help, status);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const name = reviewer.value.trim();
    if (!name) {
      reviewer.value = "";
      reviewer.reportValidity();
      return;
    }
    const review = {
      rubric_version: 1, run_id: run.id, reviewer: name, created_at: new Date().toISOString(), note: note.value.trim(),
      scores: Object.fromEntries([...scores].map(([key, input]) => [key, Number(input.value)])),
    };
    button.disabled = true;
    status.textContent = "Saving review…";
    status.removeAttribute("data-error");
    try {
      const response = await fetch(window.reportReviewEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Review-Token": params.get("review_token") || "",
        },
        body: JSON.stringify(review),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save the review.");
      status.textContent = "Review saved. Refreshing…";
      setTimeout(() => location.reload(), 300);
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Could not save the review.";
      status.dataset.error = "true";
      button.disabled = false;
    }
  });
  container.append(form);
  return container;
}

function localPreviewFrame(run) {
  const endpoint = window.reportPreviewEndpoints?.[run.id];
  if (!endpoint || !run.has_index) return null;
  const frame = element("iframe", "review-preview");
  frame.title = `Rendered entry page for ${show(run.model)}`;
  frame.loading = "lazy";
  frame.referrerPolicy = "same-origin";
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
  frame.src = `${endpoint}/`;
  return frame;
}

function deleteRunSection(run) {
  const container = element("details", "delete-run");
  container.append(element("summary", "", "Remove run from report"));
  const form = element("div", "delete-run-form");
  form.append(element(
    "p",
    "caption",
    "Removes this run and its reviews from the pending report archive. Push the report from the evaluator to publish the removal.",
  ));
  const hasLocal = Array.isArray(window.reportLocalRunIds) && window.reportLocalRunIds.includes(run.id);
  let deleteLocalInput = null;
  if (hasLocal) {
    const label = element("label", "delete-checkbox");
    deleteLocalInput = element("input");
    deleteLocalInput.type = "checkbox";
    deleteLocalInput.checked = true;
    label.append(deleteLocalInput, "Also delete local source folder in runs/ (prevents re-import on next sync)");
    form.append(label);
  } else {
    form.append(element("p", "caption", "No local source folder found in runs/."));
  }

  const actions = element("div", "delete-actions");
  const startButton = element("button", "button button-danger", "Delete run");
  startButton.type = "button";
  const confirmBox = element("div", "delete-confirm");
  confirmBox.hidden = true;
  const confirmPrompt = element("p", "caption");
  const confirmActions = element("div", "delete-actions");
  const confirmButton = element("button", "button button-danger", "Confirm delete");
  confirmButton.type = "button";
  const cancelButton = element("button", "button button-secondary", "Cancel");
  cancelButton.type = "button";
  confirmActions.append(confirmButton, cancelButton);
  confirmBox.append(confirmPrompt, confirmActions);

  const status = element("p", "caption review-status");
  status.setAttribute("role", "status");

  const updateConfirmPrompt = () => {
    confirmPrompt.textContent = deleteLocalInput?.checked
      ? "This will remove the run from the pending report and permanently delete its local folder in runs/."
      : "This will remove the run and its reviews from the pending report archive. Its local folder in runs/ (if any) will be kept.";
  };
  if (deleteLocalInput) deleteLocalInput.addEventListener("change", updateConfirmPrompt);

  startButton.addEventListener("click", () => {
    updateConfirmPrompt();
    status.textContent = "";
    status.removeAttribute("data-error");
    startButton.hidden = true;
    confirmBox.hidden = false;
    confirmButton.focus();
  });

  cancelButton.addEventListener("click", () => {
    confirmBox.hidden = true;
    startButton.hidden = false;
    startButton.focus();
  });

  confirmButton.addEventListener("click", async () => {
    confirmButton.disabled = true;
    cancelButton.disabled = true;
    if (deleteLocalInput) deleteLocalInput.disabled = true;
    status.textContent = "Deleting run…";
    status.removeAttribute("data-error");
    try {
      const response = await fetch(window.reportDeleteRunEndpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Review-Token": params.get("review_token") || "",
        },
        body: JSON.stringify({
          run_id: run.id,
          delete_local: Boolean(deleteLocalInput?.checked),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not delete the run.");
      selection.delete(run.id);
      status.textContent = result.deleted_local
        ? "Run and local source folder deleted. Returning to Explore…"
        : "Run removed from report. Returning to Explore…";
      setTimeout(() => {
        location.assign(route({}));
      }, 300);
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : "Could not delete the run.";
      status.dataset.error = "true";
      confirmButton.disabled = false;
      cancelButton.disabled = false;
      if (deleteLocalInput) deleteLocalInput.disabled = false;
    }
  });

  actions.append(startButton);
  form.append(actions, confirmBox, status);
  container.append(form);
  return container;
}

function showDetails(run) {
  view.append(link("Explore runs", route({})), element("h1", "detail-title", show(run.model)));
  view.append(element("p", "muted", `${show(run.agent)} · ${show(run.provider)} · ${promptLabel(run)}`));
  const layout = element("div", "detail-layout");
  const overview = element("section", "flow");
  const tracking = element("section", "flow");
  const capture = element("figure", "run-capture");
  capture.append(preview(run));
  if (run.thumbnail) capture.append(element("figcaption", "caption", "Offline browser capture"));
  overview.append(capture, statusLabel(run), facts([
    ["Started", formattedDate(run.started_at)], ["Finished", formattedDate(run.finished_at)],
    ["Wall time", formattedTime(run.duration_s)], ["Model family", run.model_family || run.model],
    ["Variant", modelVariant(run)], ["Agent context", run.context_length == null ? null : number.format(run.context_length)],
    ...benchmarkFacts(run),
  ]));
  const citation = validParameterSource(run);
  if (citation) overview.append(link("Model parameter source", citation));
  if (run.stop_reason) overview.append(element("p", "caption", `Stop reason: ${run.stop_reason.replaceAll("_", " ")}`));
  const telemetry = element("section");
  const telemetryBody = element("div");
  telemetry.append(element("h2", "", "Telemetry"), telemetryBody);
  const ratings = element("section", "detail-block");
  ratings.append(element("h2", "", "Human ratings"), element("p", "muted", run.review_count ? `${scoreLabel(run)} · ${run.review_count} reviewer${run.review_count === 1 ? "" : "s"}` : "No reviews yet"));
  const artifacts = element("section", "detail-block");
  artifacts.append(element("h2", "", "Artifacts"));
  tracking.append(telemetry, memoryDetails(run), ratings);
  layout.append(overview, tracking);
  view.append(layout, artifacts);
  if (window.reportDeleteRunEndpoint) {
    const manage = element("section", "detail-block");
    manage.append(element("h2", "", "Manage run"), deleteRunSection(run));
    view.append(manage);
  }

  const script = element("script");
  script.src = run.details_version ? `runs/${run.id}.js?v=${encodeURIComponent(run.details_version)}` : `runs/${run.id}.js`;
  script.addEventListener("error", () => {
    telemetryBody.append(element("p", "report-error", "Run details could not be loaded."));
  });
  script.addEventListener("load", () => {
    const data = window.reportDetails[run.id];
    if (!data) return;
    renderTurns(telemetryBody, data.telemetry);
    for (const review of data.reviews) {
      const article = element("article", "review");
      article.append(element("h3", "", review.reviewer), element("p", "caption", formattedDate(review.created_at)));
      article.append(facts(Object.entries(criteria).map(([key, label]) => [label, `${review.scores[key]} / 5`])));
      if (review.note) article.append(element("p", "review-note", review.note));
      ratings.append(article);
    }
    if (window.reportReviewEndpoint) ratings.append(reviewForm(run));
    for (const [label, text] of [["Prompt", data.prompt], [data.transcript_label || "Transcript", data.transcript]]) {
      const section = element("details");
      section.append(element("summary", "", label));
      section.append(text === null ? element("p", "muted", "Unavailable in this report.") : element("pre", "", text));
      artifacts.append(section);
    }
  });
  document.head.append(script);
}

updateNavigation();
if (!Array.isArray(window.reportRuns)) {
  view.append(element("p", "report-error", "Build the archive with python3 report.py build, then reopen this report."));
} else if (params.has("run")) {
  hero.hidden = true;
  const run = byId.get(params.get("run"));
  if (run) showDetails(run);
  else view.append(element("p", "report-error", "This run is absent from the report."), link("Explore runs", route({})));
} else if (params.get("view") === "compare") {
  hero.hidden = true;
  comparison();
} else if (params.get("view") === "efficiency") {
  hero.hidden = true;
  efficiency();
} else {
  explore();
}
