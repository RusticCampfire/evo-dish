import {Simulation, VERSION} from "./simulation/model.mjs";

const byId = id => document.getElementById(id);
const play = byId("play");
const step = byId("step");
const reset = byId("reset");
const start = byId("start");
const download = byId("download");
const speed = byId("speed");
const metric = byId("metric");
const dish = byId("dish");
const chart = byId("history");
const status = byId("status");
const whole = new Intl.NumberFormat();
const percent = new Intl.NumberFormat(undefined, {style: "percent", maximumSignificantDigits: 3});
const compact = new Intl.NumberFormat(undefined, {maximumSignificantDigits: 3});

let sim;
let running = false;
let loading = false;
let previousTime = 0;
let remainder = 0;
let totalBirths, totalAttempts, recentBirths, recentAttempts, recent, history;
let lastPaint = 0;
let frameId;

function display(value, formatter = whole) {
  if (value === null) return "—";
  if (value !== 0 && (Math.abs(value) < 1e-4 || Math.abs(value) >= 1e6)) {
    return formatter === percent ? (value * 100).toExponential(2) + "%" : value.toExponential(2);
  }
  return formatter.format(value);
}

function setStatus(message) {
  const state = loading ? "loading" : message ? "error" : !sim?.entities.length ? "extinct" : running ? "running" : "paused";
  const labels = {loading: "Loading", error: message, extinct: "Population extinct", running: "Running", paused: "Paused"};
  status.dataset.state = state;
  status.textContent = labels[state];
  play.textContent = running ? "Pause" : "Run";
  play.disabled = loading || !sim?.entities.length;
  step.disabled = running || loading || !sim?.entities.length;
  reset.disabled = loading || !sim;
  start.disabled = loading;
  download.disabled = loading || !sim;
}

async function startRun(seed, settings) {
  running = false;
  cancelAnimationFrame(frameId);
  loading = true;
  setStatus();
  try {
    const bytes = new TextEncoder().encode(seed);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    sim = new Simulation({seed, digest, settings});
    totalBirths = totalAttempts = recentBirths = recentAttempts = 0;
    recent = [];
    history = [sample()];
    const recipients = sim.settings.mutation.tightening === "shared" ? "Parent and daughter" : "Daughter only";
    byId("active-run").textContent = "Active seed " + seed + " · " + recipients + " · Stirring " +
      display(sim.settings.params.stirringProbability, percent);
  } catch (error) {
    loading = false;
    setStatus(error.message);
    return;
  }
  loading = false;
  setStatus();
  paint(performance.now());
}

function sample() {
  return {
    tick: sim.tick,
    efficiency: recentAttempts ? recentBirths / recentAttempts : null,
    ...sim.populationSummary(),
  };
}

function advance() {
  const {births, reproductionAttempts, population} = sim.step();
  totalBirths += births;
  totalAttempts += reproductionAttempts;
  recentBirths += births;
  recentAttempts += reproductionAttempts;
  recent.push({births, attempts: reproductionAttempts});
  if (recent.length > 100) {
    const old = recent.shift();
    recentBirths -= old.births;
    recentAttempts -= old.attempts;
  }
  if (sim.tick % 10 === 0) {
    history.push(sample());
    if (history.length > 101) history.shift();
  }
  if (population === 0) {
    running = false;
    setStatus();
  }
}

function frame(time) {
  if (!running) return;
  if (previousTime) remainder += Math.min(100, time - previousTime) * Number(speed.value) / 1000;
  previousTime = time;
  try {
    const stopBy = performance.now() + 12;
    while (remainder >= 1 && running && performance.now() < stopBy) {
      advance();
      remainder--;
    }
    remainder = Math.min(32, remainder);
    if (!running || time - lastPaint > 80) paint(time);
  } catch (error) {
    running = false;
    setStatus(error.message);
  }
  if (running) frameId = requestAnimationFrame(frame);
}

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
  const radius = sim.settings.setup.radius;
  const size = Math.min((width - 20) / ((2 * radius + 1) * Math.sqrt(3)),
    (height - 28) / (radius * 3 + 2));
  if (size <= 0) return;

  const background = ctx.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, height * .63);
  background.addColorStop(0, "#1c3025");
  background.addColorStop(1, "#101914");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  const locations = sim.cells.map(cell => ({
    x: width / 2 + size * Math.sqrt(3) * (cell.q + cell.r / 2),
    y: height / 2 + size * 1.5 * cell.r,
  }));
  for (const [index, cell] of sim.cells.entries()) {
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
    ctx.strokeStyle = "#395146";
    ctx.stroke();
  }

  const counts = Array(sim.cells.length).fill(0);
  for (const entity of sim.entities) {
    const index = counts[entity.cell]++;
    if (index >= 28) continue;
    const {x, y} = locations[entity.cell];
    const angle = index * 2.399963;
    const spread = Math.sqrt(index / 28) * size * .72;
    const energy = Math.min(1, entity.energy / (sim.settings.params.energyCapacity * entity.mass) || 0);
    const dot = Math.max(2, Math.min(size * .14, size * (.055 + Math.sqrt(entity.mass) * .026)));
    ctx.beginPath();
    ctx.arc(x + Math.cos(angle) * spread, y + Math.sin(angle) * spread, dot, 0, Math.PI * 2);
    ctx.fillStyle = "rgb(185 242 174 / " + (.44 + .56 * energy) + ")";
    ctx.fill();
    ctx.strokeStyle = "#14271b";
    ctx.stroke();
  }
}

function drawChart(latest) {
  const {ctx, width, height} = surface(chart);
  const name = metric.value;
  const points = history.at(-1).tick === latest.tick ? history : [...history, latest];
  const end = Math.max(100, latest.tick);
  const first = Math.max(0, end - 1000);
  const left = 76, right = width - 18, top = 14, bottom = height - 23;
  const x = t => left + (t - first) / (end - first) * (right - left);
  const proportion = name === "efficiency" || name === "meanMutationHeight";
  const largest = points.reduce((max, point) => point.tick < first ? max : Math.max(max, point[name] ?? 0), 0);
  const upper = proportion ? 1 : Math.max(name === "population" ? 1 : .01, largest);
  const y = value => bottom - value / upper * (bottom - top);
  ctx.font = "11px ui-monospace, Consolas, monospace";
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  ctx.fillStyle = "#aab9ae";
  ctx.strokeStyle = "#33423a";
  for (let i = 0; i <= 4; i++) {
    const value = upper * (i / 4);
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

function paint(time) {
  if (!sim) return;
  lastPaint = time;
  const values = sample();
  byId("tick").textContent = display(sim.tick);
  byId("population").textContent = display(values.population);
  byId("reproduction").textContent = display(totalBirths) + " / " + display(totalAttempts);
  byId("efficiency").textContent = display(totalAttempts ? totalBirths / totalAttempts : null, percent);
  byId("height").textContent = display(values.meanMutationHeight, percent);
  byId("width").textContent = display(values.meanMutationWidth, compact);
  drawDish();
  drawChart(values);
}

play.addEventListener("click", () => {
  running = !running;
  setStatus();
  previousTime = remainder = 0;
  if (running) frameId = requestAnimationFrame(frame);
  else {
    cancelAnimationFrame(frameId);
    paint(performance.now());
  }
});
step.addEventListener("click", () => {
  try {
    advance();
    paint(performance.now());
  } catch (error) {
    setStatus(error.message);
  }
});
reset.addEventListener("click", () => startRun(sim.seed, sim.settings));
byId("setup").addEventListener("submit", event => {
  event.preventDefault();
  startRun(byId("seed").value, {
    params: {stirringProbability: byId("stirring").valueAsNumber},
    mutation: {tightening: byId("tightening").value},
  });
});
download.addEventListener("click", () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(sim.settings, null, 2) + "\n"], {type: "application/json"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = "evo-dish-settings.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
metric.addEventListener("change", () => paint(performance.now()));
const resize = new ResizeObserver(() => paint(performance.now()));
resize.observe(dish);
resize.observe(chart);
byId("version").textContent = "v" + VERSION;
startRun(byId("seed").value);
