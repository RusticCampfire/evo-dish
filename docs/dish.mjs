import {reproductionProfile} from "./reproduction-profile.mjs";
import {mountEditor} from "./dish-settings.mjs?v=6";
import {VERSION} from "./simulation/model.mjs?v=6";

const byId = id => document.getElementById(id);
const play = byId("play");
const step = byId("step");
const reset = byId("reset");
const start = byId("start");
const apply = byId("apply");
const download = byId("download");
const speed = byId("speed");
const refresh = byId("refresh");
const pauseAt = byId("pause-at");
const rate = byId("tps").querySelector("strong");
const metric = byId("metric");
const dish = byId("dish");
const chart = byId("history");
const status = byId("status");
const entitySelect = byId("entity-select");
const saveRun = byId("save-run");
const loadRun = byId("load-run");
const runFile = byId("run-file");
const fileStatus = byId("file-status");
const editor = mountEditor(tune);
const worker = new Worker(new URL("./dish-worker.mjs?v=7", import.meta.url), {type: "module"});
const whole = new Intl.NumberFormat();
const percent = new Intl.NumberFormat(undefined, {style: "percent", maximumSignificantDigits: 3});
const compact = new Intl.NumberFormat(undefined, {maximumSignificantDigits: 4});

let snapshot;
let running = false, loading = true, pending = false;
let reason = "paused";
let request = "new";
let selectedCell = null, selectedEntity = null, geometry;

function display(value, formatter = whole) {
  if (value === null) return "—";
  if (value !== 0 && (Math.abs(value) < 1e-4 || Math.abs(value) >= 1e6)) {
    return formatter === percent ? (value * 100).toExponential(2) + "%" : value.toExponential(2);
  }
  return formatter.format(value);
}

function send(type, details = {}) {
  worker.postMessage({type, ...details});
}

function setStatus() {
  const state = loading ? "loading" : reason;
  const labels = {
    loading: request === "load" ? "Replaying saved run" : "Loading",
    extinct: "Population extinct", running: "Running", paused: "Paused",
    checkpoint: "Paused at tick " + display(snapshot?.sample.tick ?? 0), error: "Simulation error",
  };
  if (status.dataset.state !== state || status.textContent !== labels[state]) {
    status.dataset.state = state;
    status.textContent = labels[state];
  }
  play.textContent = running ? "Pause" : "Run";
  const stopped = !snapshot?.entities.length || reason === "error";
  play.disabled = loading || pending || stopped;
  step.disabled = running || loading || pending || stopped;
  reset.disabled = loading || !snapshot;
  start.disabled = loading;
  apply.disabled = loading || !snapshot || reason === "error";
  download.disabled = loading || !snapshot;
  saveRun.disabled = loading || !snapshot || reason === "error";
  loadRun.disabled = loading;
}

function timing() {
  if (!pauseAt.validity.valid) {
    pauseAt.reportValidity();
    return;
  }
  send("timing", {speed: Number(speed.value), refresh: Number(refresh.value), pauseAt: pauseAt.valueAsNumber || 0});
}

function command(type) {
  pending = true;
  setStatus();
  send(type);
}

function tune(params) {
  if (!loading && snapshot && reason !== "error") send("tune", {params});
}

function replace(type, values) {
  editor.cancelScheduled();
  request = type;
  loading = true;
  setStatus();
  send(type, values);
}

function saveJson(name, data) {
  const file = new Blob([JSON.stringify(data, null, 2) + "\n"], {type: "application/json"});
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function showReadings(container, rows) {
  const fragment = document.createDocumentFragment();
  for (const [label, value, formatter = compact] of rows) {
    const row = document.createElement("div");
    const term = document.createElement("dt");
    term.textContent = label;
    const reading = document.createElement("dd");
    reading.textContent = typeof value === "number" || value === null ? display(value, formatter) : value;
    row.append(term, reading);
    fragment.append(row);
  }
  container.replaceChildren(fragment);
}

function observe() {
  const {sample, totals, latest, maxGeneration, peak} = snapshot;
  showReadings(byId("run-readings"), [
    ["Peak population", peak, whole], ["Max living generation", maxGeneration, whole],
    ["Biomass", sample.biomass], ["Mean body mass", sample.meanMass],
    ["Food stock", sample.foodStock], ["Mean stored energy", sample.meanEnergy],
    ["Mean reproduction bias", sample.meanBias], ["Mean energy weight", sample.meanEnergyWeight],
    ["Growths / attempts", display(latest?.growths ?? 0) + " / " + display(latest?.growthAttempts ?? 0)],
    ["Births / attempts (whole run)", display(totals.births) + " / " + display(totals.reproductionAttempts)],
    ["Stirs this tick", latest?.stirs ?? 0], ["Sudden deaths (total)", totals.suddenDeaths, whole],
    ["Persistence deaths (total)", totals.persistenceDeaths, whole], ["Food in this tick", latest?.foodProduced ?? 0],
    ["Food eaten this tick", latest?.foodConsumed ?? 0], ["Food recycled this tick", latest?.foodRecycled ?? 0],
    ["Copying errors / changes", display(totals.errorDraws) + " / " + display(totals.mutations)],
  ]);
}

function inspect() {
  const cell = snapshot?.cells[selectedCell];
  byId("hex-address").textContent = cell ? cell.q + ", " + cell.r : "";
  const occupants = cell ? snapshot.entities.filter(entity => entity.cell === selectedCell) : [];
  byId("hex-reading").textContent = cell ?
    display(occupants.length) + " entities · Food " + display(cell.food, compact) : "Select a hex in the dish.";
  const ids = occupants.map(entity => String(entity.id));
  const options = Array.from(entitySelect.options);
  if (options.length !== ids.length || options.some((option, index) => option.value !== ids[index])) {
    entitySelect.replaceChildren(...ids.map(id => new Option("Entity " + id, id)));
  }
  const entity = occupants.find(candidate => candidate.id === selectedEntity) ?? occupants[0];
  selectedEntity = entity?.id ?? null;
  entitySelect.disabled = !entity;
  if (entity) entitySelect.value = String(entity.id);
  showReadings(byId("entity-reading"), entity ? [
    ["Mass", entity.mass], ["Energy", entity.energy], ["Generation", entity.generation, whole],
    ["Parent", entity.parentId ?? "Founder", whole], ["Bias", entity.genes.b],
    ["Energy weight", entity.genes.wE], ["Error chance", entity.mutation.height, percent],
    ["Step half-width", entity.mutation.width],
  ] : []);
}

function focusCell(index) {
  if (index === null || !snapshot?.cells[index]) return;
  selectedCell = index;
  byId("inspector").open = true;
  inspect();
  drawDish();
}

function paint() {
  if (!snapshot) return;
  const {sample, settings, seed, cells} = snapshot;
  byId("tick").textContent = display(sample.tick);
  byId("population").textContent = display(sample.population);
  byId("reproduction").textContent = display(sample.recentBirths) + " / " + display(sample.recentAttempts);
  byId("efficiency").textContent = display(sample.efficiency, percent);
  byId("height").textContent = display(sample.meanMutationHeight, percent);
  byId("width").textContent = display(sample.meanMutationWidth, compact);
  byId("dish-size").textContent = cells.length + " hexes";
  byId("active-run").textContent = "Active seed " + seed + " · " +
    (settings.mutation.tightening === "shared" ? "Parent and daughter" : "Daughter only") +
    " · Stirring " + display(settings.params.stirringProbability, percent);
  if (byId("run-readings").parentElement.open) observe();
  if (byId("inspector").open) inspect();
  drawDish();
  drawChart(sample);
}

worker.addEventListener("message", ({data}) => {
  switch (data.type) {
    case "frame":
      snapshot = data;
      running = data.running;
      reason = data.reason;
      pending = false;
      setStatus();
      paint();
      if (data.wait) requestAnimationFrame(() => send("painted", {frame: data.frame}));
      break;
    case "rate":
      rate.textContent = data.value ? display(data.value, compact) : "0";
      break;
    case "state":
      ({running, reason} = data);
      pending = false;
      setStatus();
      break;
    case "replaced":
      loading = false;
      pending = false;
      selectedCell = selectedEntity = null;
      if (data.loaded) {
        editor.showLoaded(snapshot.settings, snapshot.seed);
        if (data.playback) {
          if (Array.from(speed.options).some(option => option.value === String(data.playback.speed))) speed.value = data.playback.speed;
          if (Array.from(refresh.options).some(option => option.value === String(data.playback.refresh))) refresh.value = data.playback.refresh;
          if (Number.isSafeInteger(data.playback.pauseAt) && data.playback.pauseAt >= 0) pauseAt.value = data.playback.pauseAt;
          timing();
        }
        fileStatus.textContent = "Run restored at tick " + display(snapshot.sample.tick) + ".";
      }
      setStatus();
      paint();
      break;
    case "tuned": {
      const feeChanged = snapshot.settings.params.reproductionCost !== data.settings.params.reproductionCost;
      editor.note("Live parameters applied after tick " + display(data.tick) + ".");
      snapshot.settings = data.settings;
      if (feeChanged && metric.value === "sigmoid") drawChart(snapshot.sample);
      break;
    }
    case "settings":
      saveJson("evo-dish-settings.json", data.settings);
      break;
    case "saved":
      saveJson("evo-dish-run-" + data.saved.tick + ".json", data.saved);
      fileStatus.textContent = "Saved at tick " + display(data.saved.tick) + ".";
      break;
    case "error":
      running = data.running ?? false;
      const restoring = loading && request === "load";
      loading = false;
      pending = false;
      reason = data.reason ?? "error";
      setStatus();
      if (restoring) fileStatus.textContent = data.message;
      else editor.note(data.message, true);
      break;
  }
});

worker.addEventListener("error", event => {
  loading = running = false;
  reason = "error";
  setStatus();
  editor.note(event.message || "The simulation worker could not start.", true);
});

play.addEventListener("click", () => command(running ? "pause" : "run"));
step.addEventListener("click", () => command("step"));
reset.addEventListener("click", () => replace("reset"));
for (const control of [speed, refresh, pauseAt]) control.addEventListener("change", timing);
byId("setup").noValidate = true;
byId("setup").addEventListener("submit", event => {
  event.preventDefault();
  try {
    replace("new", {seed: editor.readSeed(), settings: editor.readSettings()});
    editor.note("");
  } catch (error) {
    editor.note(error.message, true);
  }
});
apply.addEventListener("click", () => {
  try {
    tune(editor.readLiveSettings());
  } catch (error) {
    editor.note(error.message, true);
  }
});
download.addEventListener("click", () => send("download-settings"));
saveRun.addEventListener("click", () => send("save"));
loadRun.addEventListener("click", () => runFile.click());
runFile.addEventListener("change", async () => {
  const file = runFile.files[0];
  runFile.value = "";
  if (!file) return;
  try {
    const saved = JSON.parse(await file.text());
    fileStatus.textContent = "";
    replace("load", {saved});
  } catch (error) {
    fileStatus.textContent = error.message;
  }
});

entitySelect.addEventListener("change", () => {
  selectedEntity = Number(entitySelect.value);
  inspect();
});
byId("inspector").addEventListener("toggle", () => {
  if (byId("inspector").open && snapshot) inspect();
});
byId("run-readings").parentElement.addEventListener("toggle", () => {
  if (snapshot && byId("run-readings").parentElement.open) observe();
});
dish.addEventListener("click", event => {
  if (!geometry) return;
  const bounds = dish.getBoundingClientRect();
  const x = event.clientX - bounds.left;
  const y = event.clientY - bounds.top;
  const hit = geometry.locations.findIndex(point => {
    const dx = Math.abs(x - point.x), dy = Math.abs(y - point.y);
    return dx <= Math.sqrt(3) * geometry.size / 2 && dy + dx / Math.sqrt(3) <= geometry.size;
  });
  if (hit >= 0) focusCell(hit);
});
dish.addEventListener("keydown", event => {
  const direction = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]}[event.key];
  if (!direction || !snapshot) return;
  event.preventDefault();
  const cell = snapshot.cells[selectedCell];
  const q = cell ? cell.q + direction[0] : 0;
  const r = cell ? cell.r + direction[1] : 0;
  focusCell(snapshot.cells.findIndex(cell => cell.q === q && cell.r === r));
});

metric.addEventListener("change", () => { if (snapshot) drawChart(snapshot.sample); });
const resize = new ResizeObserver(() => {
  if (!snapshot) return;
  drawDish();
  drawChart(snapshot.sample);
});
resize.observe(dish);
resize.observe(chart);
byId("version").textContent = "Engine v" + VERSION;
timing();
replace("new", {seed: editor.readSeed()});

function surface(canvas) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const pixelWidth = Math.round(width * ratio);
  const pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return {ctx, width, height};
}

function drawDish() {
  const {ctx, width, height} = surface(dish);
  const {settings, cells, entities} = snapshot;
  const radius = settings.setup.radius;
  const size = Math.min((width - 20) / ((2 * radius + 1) * Math.sqrt(3)),
    (height - 28) / (radius * 3 + 2));
  if (size <= 0) return;

  const background = ctx.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, height * .63);
  background.addColorStop(0, "#1c3025");
  background.addColorStop(1, "#101914");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  const locations = cells.map(cell => ({
    x: width / 2 + size * Math.sqrt(3) * (cell.q + cell.r / 2),
    y: height / 2 + size * 1.5 * cell.r,
  }));
  geometry = {locations, size};
  for (const [index, cell] of cells.entries()) {
    const {x, y} = locations[index];
    const food = Math.min(1, Math.log1p(cell.food) / Math.log(160));
    ctx.beginPath();
    for (let point = 0; point < 6; point++) {
      const angle = point * Math.PI / 3 - Math.PI / 2;
      ctx.lineTo(x + Math.cos(angle) * size * .96, y + Math.sin(angle) * size * .96);
    }
    ctx.closePath();
    ctx.fillStyle = "rgb(206 163 99 / " + food * .43 + ")";
    ctx.fill();
    ctx.strokeStyle = index === selectedCell ? "#b7eead" : "#395146";
    ctx.lineWidth = index === selectedCell ? 2 : 1;
    ctx.stroke();
  }

  const counts = Array(cells.length).fill(0);
  for (const entity of entities) {
    const index = counts[entity.cell]++;
    if (index >= 28) continue;
    const {x, y} = locations[entity.cell];
    const angle = index * 2.399963;
    const spread = Math.sqrt(index / 28) * size * .72;
    const energy = Math.min(1, entity.energy / (settings.params.energyCapacity * entity.mass) || 0);
    const dot = Math.max(2, Math.min(size * .14, size * (.055 + Math.sqrt(entity.mass) * .026)));
    ctx.beginPath();
    ctx.arc(x + Math.cos(angle) * spread, y + Math.sin(angle) * spread, dot, 0, Math.PI * 2);
    ctx.fillStyle = "rgb(185 242 174 / " + (.44 + .56 * energy) + ")";
    ctx.fill();
    ctx.strokeStyle = "#14271b";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

function drawChart(latest) {
  const sigmoid = metric.value === "sigmoid";
  byId("sigmoid-note").hidden = !sigmoid;
  if (sigmoid) {
    drawSigmoid();
    return;
  }
  chart.setAttribute("aria-label", "Selected simulation history");
  const {ctx, width, height} = surface(chart);
  const name = metric.value;
  const {history} = snapshot;
  const points = history.at(-1).tick === latest.tick ? history : [...history, latest];
  const end = Math.max(100, latest.tick);
  const first = Math.max(0, end - 5000);
  const left = 76, right = width - 18, top = 14, bottom = height - 23;
  const x = t => left + (t - first) / (end - first) * (right - left);
  const proportion = name === "efficiency" || name === "meanMutationHeight";
  const largest = points.reduce((max, point) => point.tick < first ? max : Math.max(max, point[name] ?? 0), 0);
  const upper = proportion ? 1 : Math.max(name === "population" ? 1 : .01, largest);
  const lower = points.reduce((min, point) => point.tick < first ? min : Math.min(min, point[name] ?? 0), 0);
  const y = value => bottom - (value - lower) / (upper - lower) * (bottom - top);
  ctx.font = "11px ui-monospace, Consolas, monospace";
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  ctx.fillStyle = "#aab9ae";
  ctx.strokeStyle = "#33423a";
  for (let i = 0; i <= 4; i++) {
    const value = lower * (1 - i / 4) + upper * (i / 4);
    const position = y(value);
    ctx.beginPath();
    ctx.moveTo(left, position);
    ctx.lineTo(right, position);
    ctx.stroke();
    ctx.fillText(display(value, proportion ? percent : compact), left - 8, position);
  }
  ctx.textAlign = "left";
  ctx.fillText("Tick " + display(first), left, height - 9);
  ctx.textAlign = "right";
  ctx.fillText(display(end), right, height - 9);
  ctx.beginPath();
  let connected = false;
  for (const point of points) {
    if (point.tick < first || point[name] === null) {
      connected = false;
      continue;
    }
    if (connected) ctx.lineTo(x(point.tick), y(point[name]));
    else ctx.moveTo(x(point.tick), y(point[name]));
    connected = true;
  }
  ctx.strokeStyle = "#b7eead";
  ctx.lineWidth = 2;
  ctx.stroke();
  if (latest[name] !== null) {
    ctx.beginPath();
    ctx.arc(x(latest.tick), y(latest[name]), 3, 0, Math.PI * 2);
    ctx.fillStyle = "#b7eead";
    ctx.fill();
  }
}


let lastProfileFrame;
let lastProfile;

function drawSigmoid() {
  const {ctx, width, height} = surface(chart);
  const left = 56, right = width - 18, top = 14, bottom = height - 38;
  const {entities, settings} = snapshot;
  const fee = settings.params.reproductionCost;
  const note = byId("sigmoid-note");
  ctx.font = "11px ui-monospace, Consolas, monospace";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#aab9ae";
  if (!entities.length) {
    ctx.textAlign = "left";
    ctx.fillText("No living entities", left, (top + bottom) / 2);
    note.hidden = true;
    chart.setAttribute("aria-label", "Reproduction sigmoid, no living entities");
    return;
  }
  if (lastProfileFrame !== snapshot || lastProfile.fee !== fee) {
    lastProfile = reproductionProfile(entities, fee);
    lastProfileFrame = snapshot;
  }
  const {points, upper, sampled} = lastProfile;
  const x = energy => left + energy / upper * (right - left);
  const y = probability => bottom - probability * (bottom - top);
  const short = width < 430;
  const axisMax = display(upper, compact);
  const description = "Mean attempt probability and middle 80% of living entities";
  chart.setAttribute("aria-label", description + ", stored energy from 0 to " + axisMax +
    ", reproduction fee " + display(fee, compact));
  const sampleNote = sampled === entities.length ? "" : " · " + whole.format(sampled) + " sampled";
  note.textContent = "Mean attempt probability · Middle 80% shaded · Dashed line marks the fee" + sampleNote;
  note.hidden = false;

  ctx.textAlign = "right";
  ctx.strokeStyle = "#33423a";
  ctx.lineWidth = 1;
  for (const probability of [0, .25, .5, .75, 1]) {
    const row = y(probability);
    ctx.beginPath();
    ctx.moveTo(left, row);
    ctx.lineTo(right, row);
    ctx.stroke();
    ctx.fillText(display(probability, percent), left - 8, row);
  }

  ctx.beginPath();
  for (const point of points) ctx.lineTo(x(point.energy), y(point.high));
  for (let i = points.length - 1; i >= 0; i--) {
    const point = points[i];
    ctx.lineTo(x(point.energy), y(point.low));
  }
  ctx.closePath();
  ctx.fillStyle = "rgb(183 238 173 / .18)";
  ctx.fill();

  ctx.save();
  ctx.strokeStyle = "#cfaf7e";
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(x(fee), top);
  ctx.lineTo(x(fee), bottom);
  ctx.stroke();
  ctx.restore();

  ctx.beginPath();
  for (const point of points) ctx.lineTo(x(point.energy), y(point.mean));
  ctx.strokeStyle = "#b7eead";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = "#aab9ae";
  const intervals = short ? 2 : 4;
  for (let i = 0; i <= intervals; i++) {
    const value = upper * (i / intervals);
    ctx.textAlign = i === 0 ? "left" : i === intervals ? "right" : "center";
    ctx.fillText(display(value, compact), x(value), bottom + 12);
  }
  ctx.textAlign = "center";
  ctx.fillText("Stored energy", (left + right) / 2, height - 8);

  const label = "Fee " + display(fee, compact);
  const labelOnRight = right - x(fee) >= ctx.measureText(label).width + 6;
  ctx.textAlign = labelOnRight ? "left" : "right";
  ctx.fillStyle = "#cfaf7e";
  ctx.fillText(label, x(fee) + (labelOnRight ? 5 : -5), top + 11);
}
