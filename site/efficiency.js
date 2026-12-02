"use strict";

const memoryKinds = {
  vram: "Dedicated VRAM", ram: "System RAM", unified: "Unified memory", integrated_gpu: "Integrated GPU pool",
};
const memoryReasons = {
  remote_provider: "Memory was unavailable from the remote inference host.",
  disabled: "Memory sampling was disabled for this run.",
  unavailable: "No usable workload samples were recorded.",
};
const measurementLabel = {
  peak: "Peak used", increase: "Peak increase",
};
const memorySources = {
  linux_meminfo: "Linux MemAvailable", mac_vm_stat: "macOS vm_stat", linux_drm: "DRM counters",
  intel_dmem: "Intel dmem cgroup", nvidia_smi: "NVIDIA SMI", linux_gpu: "Linux GPU counters",
};
const measureFormat = new Intl.NumberFormat(undefined, {maximumFractionDigits: 2});

function validParameterSource(run) {
  const benchmark = run.benchmark;
  if (!Number.isSafeInteger(benchmark?.parameter_count) || benchmark.parameter_count <= 0) return null;
  try {
    const source = new URL(benchmark.parameter_source);
    if (source.protocol === "https:" && !source.username && !source.password && !source.search) return source.href;
  } catch {
    return null;
  }
  return null;
}

function benchmarkFacts(run) {
  const benchmark = run.benchmark;
  if (!benchmark) return [];
  const source = validParameterSource(run);
  return [
    ["Hardware", run.hardware], ["Load state", benchmark.load_state],
    ["Total parameters", source ? number.format(benchmark.parameter_count) : null],
    ["Active parameters", source && benchmark.active_parameter_count ? number.format(benchmark.active_parameter_count) : null],
    ["Provider context", benchmark.provider_context_length ? number.format(benchmark.provider_context_length) : null],
    ["Runtime", benchmark.runtime], ["GPU offload", benchmark.gpu_offload], ["KV cache", benchmark.kv_cache],
  ].filter(([, value]) => value != null);
}

function memoryPool(run, kind) {
  const pool = run.memory?.pools?.[kind];
  if (run.memory?.method !== "host_sampled_used_v1" || !Number.isFinite(pool?.peak_used_gib) || !pool.workload_samples) return null;
  return pool;
}

function memoryPeaks(run) {
  return Object.entries(memoryKinds).flatMap(([kind, name]) => {
    const pool = memoryPool(run, kind);
    return pool ? [[`${name} peak`, `${measureFormat.format(pool.peak_used_gib)} GiB`]] : [];
  });
}

function memoryDetails(run) {
  const box = element("section", "detail-block");
  box.append(element("h2", "", "Inference host memory"));
  const peaks = memoryPeaks(run);
  if (!peaks.length) {
    box.append(element("p", "muted", memoryReasons[run.memory?.status] ?? "This run predates memory sampling."));
    return box;
  }
  box.append(element("p", "caption", "Host-wide sampled use. The pre-run baseline can include other workloads or an already-loaded model."));
  const host = [run.memory.host_os === "Darwin" ? "macOS" : run.memory.host_os, run.memory.host_arch].filter(Boolean).join(" · ");
  if (host) box.append(element("p", "caption", host));
  for (const [kind, label] of Object.entries(memoryKinds)) {
    const pool = memoryPool(run, kind);
    if (!pool) continue;
    const increase = Number.isFinite(pool.baseline_used_gib) ? Math.max(0, pool.peak_used_gib - pool.baseline_used_gib) : null;
    const section = element("section", "memory-summary");
    section.append(element("h3", "", label), facts([
      ["Capacity", `${measureFormat.format(pool.capacity_gib)} GiB`],
      ["Baseline used", Number.isFinite(pool.baseline_used_gib) ? `${measureFormat.format(pool.baseline_used_gib)} GiB` : null],
      ["Peak used", `${measureFormat.format(pool.peak_used_gib)} GiB`],
      ["Peak increase", increase === null ? null : `${measureFormat.format(increase)} GiB`],
      ["Workload samples", number.format(pool.workload_samples)],
      ["Source", (pool.sources || []).map(source => memorySources[source]).filter(Boolean).join(", ") || null],
      ["Reported devices", pool.device_count == null ? null : number.format(pool.device_count)],
    ].filter(([label, value]) => label !== "Reported devices" || value !== null)));
    box.append(section);
  }
  return box;
}

function niceLimit(maximum) {
  if (maximum <= 0) return 1;
  const scale = 10 ** Math.floor(Math.log10(maximum));
  return Math.ceil(maximum / scale * 2) / 2 * scale;
}

function scatter(title, points, axes, emptyText) {
  const panel = element("section", "efficiency-panel");
  panel.append(element("h2", "", title));
  if (!points.length) {
    panel.append(element("p", "muted", emptyText));
    return panel;
  }
  const right = niceLimit(Math.max(...points.map(point => point.x)));
  const [bottom, top] = axes.yRange ?? [0, niceLimit(Math.max(...points.map(point => point.y)))];
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 400 190");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.setAttribute("role", "group");
  svg.setAttribute("aria-label", `${title}. ${points.length} ${points.length === 1 ? "run" : "runs"}.`);
  const ticks = element("div", "scatter-y-ticks caption");
  for (let step = 0; step <= 4; step++) {
    const y = 7 + 44 * step;
    const line = document.createElementNS(ns, "line");
    for (const [key, value] of Object.entries({x1: 7, x2: 393, y1: y, y2: y})) line.setAttribute(key, value);
    line.setAttribute("class", "scatter-grid");
    svg.append(line);
    ticks.append(element("span", "", measureFormat.format(top - (top - bottom) * step / 4)));
  }
  for (const point of points) {
    const node = document.createElementNS(ns, "a");
    const text = `${show(point.run.model)} · ${axes.x}: ${measureFormat.format(point.x)} · ${axes.y}: ${measureFormat.format(point.y)}`;
    node.setAttribute("href", route({run: point.run.id}));
    node.setAttribute("aria-label", text);
    const hint = document.createElementNS(ns, "title");
    hint.textContent = text;
    const dot = document.createElementNS(ns, "circle");
    dot.setAttribute("cx", 7 + point.x / right * 386);
    dot.setAttribute("cy", 183 - (point.y - bottom) / (top - bottom) * 176);
    dot.setAttribute("r", 5);
    node.append(hint, dot);
    svg.append(node);
  }
  const graphic = element("div", "scatter-layout");
  const xTicks = element("div", "scatter-x-ticks caption");
  for (let step = 0; step <= 4; step++) xTicks.append(element("span", "", measureFormat.format(right * step / 4)));
  graphic.append(ticks, svg, xTicks);
  panel.append(element("p", "caption", axes.y), graphic, element("p", "scatter-axis caption", axes.x));
  return panel;
}

function contextLabel(run) {
  const agent = run.context_length;
  const provider = run.benchmark?.provider_context_length;
  if (agent == null && provider == null) return "Unknown";
  return `${agent == null ? "Unknown" : number.format(agent)} agent · ${provider == null ? "Unknown" : number.format(provider)} provider`;
}

function ranking(rows, measurement) {
  const section = element("section", "detail-block");
  section.append(element("h2", "", "Measured runs"));
  if (!rows.length) return section;
  const header = element("thead");
  const tr = element("tr");
  for (const label of ["Run", measurement === "peak" ? "Peak (GiB)" : "Increase (GiB)", "Parameters (B)", "GiB / B", "Samples"]) {
    const cell = element("th", "", label);
    cell.scope = "col";
    tr.append(cell);
  }
  header.append(tr);
  const body = element("tbody");
  const sorted = [...rows].sort((a, b) => {
    if (a.efficiency == null && b.efficiency == null) return a.gib - b.gib;
    if (a.efficiency == null) return 1;
    if (b.efficiency == null) return -1;
    return a.efficiency - b.efficiency || a.gib - b.gib;
  });
  for (const row of sorted) {
    const item = element("tr");
    const name = element("th");
    name.scope = "row";
    name.append(runLink(row.run), element("span", "caption", `${show(row.run.provider)} · ${row.run.hardware || "Hardware unlabeled"}`));
    item.append(name);
    for (const value of [row.gib, row.billions, row.efficiency, row.pool.workload_samples]) {
      item.append(element("td", "metric", value == null ? "—" : measureFormat.format(value)));
    }
    body.append(item);
  }
  const table = element("table", "memory-ranking");
  table.append(header, body);
  const scroll = element("div", "memory-table-scroll");
  scroll.append(table);
  section.append(scroll);
  return section;
}

function efficiency() {
  efficiencyLink.setAttribute("aria-current", "page");
  const completed = runs.filter(run => run.status === "done" && run.has_index);
  const measured = completed.filter(run => Object.keys(memoryKinds).some(kind => memoryPool(run, kind)));
  const header = element("div", "flow");
  header.append(element("h1", "detail-title", "Memory efficiency"), element("p", "muted", "Compare sampled inference-host memory across completed runs."));
  const controls = element("div", "filters efficiency-filters");
  const [poolField, pool] = selectField("Memory pool", Object.entries(memoryKinds));
  pool.value = Object.hasOwn(memoryKinds, params.get("e_pool")) ? params.get("e_pool") : (
    Object.keys(memoryKinds).find(kind => measured.some(run => memoryPool(run, kind))) || "vram"
  );
  const [modeField, mode] = selectField("Measure", Object.entries(measurementLabel));
  mode.value = params.get("e_mode") === "increase" ? "increase" : "peak";
  controls.append(poolField, modeField);
  const fields = new Map();
  const filters = [
    ["e_prompt", "Prompt revision", promptLabel], ["e_provider", "Provider", run => show(run.provider)],
    ["e_hardware", "Hardware", run => run.hardware || "Unlabeled"], ["e_context", "Context", contextLabel],
    ["e_load", "Load state", run => run.benchmark?.load_state || "unknown"],
  ];
  for (const [key, label, value] of filters) {
    const names = [...new Set(measured.map(value))].sort((a, b) => a.localeCompare(b));
    if (!names.length) continue;
    const [field, select] = selectField(label, names.map(name => [name, name]), "All");
    select.value = names.includes(params.get(key)) ? params.get(key) : "";
    fields.set(key, {select, value});
    controls.append(field);
  }
  const qualification = element("p", "caption efficiency-note", "Host-wide estimates. Match the hardware, prompt, context, and load state for a fair comparison.");
  const result = element("div");
  view.append(header, controls, qualification, result);
  const render = () => {
    params.set("e_pool", pool.value);
    params.set("e_mode", mode.value);
    for (const [key, {select}] of fields) {
      if (select.value) params.set(key, select.value);
      else params.delete(key);
    }
    const rows = measured.flatMap(run => {
      const sample = memoryPool(run, pool.value);
      if (!sample || [...fields.values()].some(({select, value}) => select.value && value(run) !== select.value)) return [];
      if (mode.value === "increase" && !Number.isFinite(sample.baseline_used_gib)) return [];
      const gib = mode.value === "increase" ? Math.max(0, sample.peak_used_gib - sample.baseline_used_gib) : sample.peak_used_gib;
      const billions = validParameterSource(run) ? run.benchmark.parameter_count / 1e9 : null;
      return [{run, gib, billions, pool: sample, efficiency: billions == null ? null : gib / billions}];
    });
    result.replaceChildren();
    updateNavigation();
    if (!rows.length) {
      const empty = !measured.length ? "No completed runs have memory measurements yet." : (
        mode.value === "increase" ? "No runs with a memory baseline match these filters." : "No runs match this memory pool and these filters."
      );
      result.append(element("p", "efficiency-empty", empty));
      return;
    }
    result.append(element("p", "caption efficiency-coverage", `${rows.length} shown · ${measured.length} measured of ${completed.length} completed runs`));
    const charts = element("div", "efficiency-charts");
    const size = rows.filter(row => row.billions != null).map(row => ({run: row.run, x: row.billions, y: row.gib}));
    const quality = rows.filter(row => Number.isFinite(row.run.score)).map(row => ({run: row.run, x: row.gib, y: row.run.score}));
    const units = mode.value === "increase" ? "Peak increase over baseline (GiB)" : "Peak used (GiB)";
    charts.append(
      scatter("Memory by model size", size, {x: "Total model parameters (B)", y: units}, "No runs in this view have a sourced parameter count."),
      scatter("Quality and memory", quality, {x: units, y: "Human rating (out of 5)", yRange: [1, 5]}, "No runs in this view have a human rating."),
    );
    result.append(charts, ranking(rows, mode.value));
  };
  controls.addEventListener("change", () => {
    render();
    history.replaceState(null, "", route({view: "efficiency"}));
  });
  render();
}
