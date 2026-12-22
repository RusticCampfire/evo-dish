import {mountFavicon} from "./dish-favicon.mjs?v=12";
import {createPelletPainter, foodInReach} from "./dish-pellets.mjs?v=11";
import {factorKeys} from "./simulation/factors.mjs?v=10";
import {reproductionProfile} from "./reproduction-profile.mjs";
import {mountEditor} from "./dish-settings.mjs?v=14";
import {VERSION} from "./simulation/model.mjs?v=12";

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
const paintPellets = createPelletPainter();
const status = byId("status");
const setFaviconRunning = mountFavicon(byId("favicon"));
const entitySelect = byId("entity-select");
const saveRun = byId("save-run");
const loadRun = byId("load-run");
const runFile = byId("run-file");
const fileStatus = byId("file-status");
const editor = mountEditor(tune);
const worker = new Worker(new URL("./dish-worker.mjs?v=14", import.meta.url), {type: "module"});
const whole = new Intl.NumberFormat();
const percent = new Intl.NumberFormat(undefined, {style: "percent", maximumSignificantDigits: 3});
const compact = new Intl.NumberFormat(undefined, {maximumSignificantDigits: 4});

let snapshot;
let running = false, loading = true, pending = false;
let reason = "paused";
let request = "new";
let selectedEntity = null, geometry, anchor = {x:0,y:0};
const zoom = byId("zoom");
const inspector = byId("inspector");
const tip = byId("map-tip");
const chosen = () => snapshot.entities.find(e=>e.id===selectedEntity);

const slider = byId("timeline"), tickField = byId("view-tick"), goLive = byId("go-live");
const viewState = byId("view-state"), marks = byId("change-marks");
let live, target = null, seekId = 0, queuedSeek, changeTicks = [];
let dragEnd = null;
const reviewing = () => target !== null;

function drawTimeline() {
  if (!live) return;
  const first = live.first, end = live.sample.tick;
  const bound = dragEnd ?? end;
  const position = target ?? bound;
  slider.min = tickField.min = first;
  slider.max = bound;
  tickField.max = end;
  slider.disabled = tickField.disabled = loading || end === first;
  goLive.disabled = loading || !reviewing();
  slider.value = position;
  slider.setAttribute("aria-valuetext", "Tick " + whole.format(position) + " of " + whole.format(end));
  if (document.activeElement !== tickField) tickField.value = target ?? end;
  byId("latest-tick").textContent = whole.format(end);
  byId("live-label").textContent = reviewing() ? "Go live" : "Live";
  viewState.hidden = !reviewing();
  if (reviewing()) viewState.textContent = snapshot.sample.tick === target
    ? "Viewing tick " + whole.format(target)
    : "Tick " + whole.format(snapshot.sample.tick) + " · seeking " + whole.format(target) + "…";
  const events = changeTicks.filter(t => t >= first && t <= bound);
  if (marks.childElementCount !== events.length) {
    marks.replaceChildren(...events.map(() => document.createElement("i")));
  }
  for (let i = 0; i < events.length; ++i)
    marks.children[i].style.left = (100 * (events[i] - first) / Math.max(1, bound - first)) + "%";
  slider.title = "View tick " + whole.format(position) + (events.length
    ? " · Parameter changes at " + events.slice(-10).map(t => whole.format(t)).join(", ") : "");
}

function followLive() {
  if (!live) return;
  cancelAnimationFrame(queuedSeek);
  seekId++;
  if (reviewing()) send("live");
  target = null;
  dragEnd = null;
  document.body.classList.remove("reviewing");
  editor.preview(null);
  snapshot = live;
  setStatus();
  paint();
}

function showTick(tick) {
  if (loading || !live || !Number.isSafeInteger(tick)) return;
  if (tick >= (dragEnd ?? live.sample.tick)) return followLive();
  tick = Math.max(live.first, tick);
  if (target === tick) return;
  if (!reviewing()) {
    document.body.classList.add("reviewing");
    editor.preview(snapshot);
  }
  target = tick;
  const id = ++seekId;
  setStatus();
  cancelAnimationFrame(queuedSeek);
  queuedSeek = requestAnimationFrame(() => send("seek", {tick, id, preview: dragEnd !== null}));
}

slider.addEventListener("pointerdown", () => { if (live) dragEnd = live.sample.tick; });
function finishDrag() {
  if (dragEnd === null) return;
  dragEnd = null;
  drawTimeline();
}
window.addEventListener("pointerup", finishDrag);
window.addEventListener("pointercancel", finishDrag);
slider.addEventListener("input", () => showTick(slider.valueAsNumber));
slider.addEventListener("keydown", event => {
  if (event.key === "Escape") followLive();
});
goLive.addEventListener("click", followLive);
tickField.addEventListener("focus", () => tickField.select());
tickField.addEventListener("keydown", event => {
  if (event.key === "Escape") tickField.value = target ?? live.sample.tick;
  if (event.key === "Enter" || event.key === "Escape") {
    event.preventDefault();
    tickField.blur();
  }
});
tickField.addEventListener("change", () => {
  if (Number.isSafeInteger(tickField.valueAsNumber)) showTick(tickField.valueAsNumber);
});
tickField.addEventListener("blur", drawTimeline);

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
    loading: request === "load" ? "Opening checkpoint" : "Loading",
    extinct: "Population extinct", running: "Running", paused: "Paused",
    checkpoint: "Paused at tick " + whole.format(live?.sample.tick ?? 0), error: "Simulation error",
  };
  if (status.dataset.state !== state || status.textContent !== labels[state]) {
    setFaviconRunning(state === "running");
    status.dataset.state = state;
    status.textContent = labels[state];
  }
  play.textContent = running ? "Pause" : "Run";
  const stopped = !live?.entities.length || reason === "error";
  play.disabled = loading || pending || stopped;
  step.disabled = loading || pending || (!reviewing() && (running || stopped));
  step.title = reviewing() ? "View the next recorded tick" : "Advance the simulation one tick";
  reset.disabled = loading || !snapshot;
  start.disabled = loading;
  apply.disabled = loading || !snapshot || reason === "error";
  download.disabled = loading || !snapshot;
  saveRun.disabled = loading || !snapshot || reason === "error" || reviewing();
  saveRun.title = reviewing() ? "Return to live to save the run" : "Save the active run";
  drawTimeline();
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

function tune(changes) {
  if (!loading && !reviewing() && snapshot && reason !== "error") send("tune", changes);
}

function replace(type, values) {
  if (reviewing()) followLive();
  dragEnd = null;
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

const factorNames = {widenHeight: "Widen height", widenWidth: "Widen width",
  tightenHeight: "Tighten height", tightenWidth: "Tighten width"};
const inheritanceNames = {fixed: "Fixed", retention: "Inherited · retention", relative: "Inherited · relative", log: "Inherited · logarithmic"};

function factorReadings(factors) {
  return Object.entries(factorNames).map(([key, name]) => {
    const k = factors[key];
    if (k === Number.MAX_VALUE) return [name, "MAX"];
    if (k > 1 && k < 1.001) return [name, "1 + " + (k - 1).toExponential(2)];
    return [name, k];
  });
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
    ["Wall hits this tick", latest?.wallHits ?? 0], ["Entities fed this tick", latest?.fed ?? 0],
    ["Contested claims", latest?.contestedClaims ?? 0], ["Feeding rounds", latest?.feedingRounds ?? 0], ["Sudden deaths (total)", totals.suddenDeaths, whole],
    ["Persistence deaths (total)", totals.persistenceDeaths, whole], ["Food in this tick", latest?.foodProduced ?? 0],
    ["Food eaten this tick", latest?.foodConsumed ?? 0], ["Food recycled this tick", latest?.foodRecycled ?? 0],
    ["Copying errors / changes", display(totals.errorDraws) + " / " + display(totals.mutations)],
  ]);
}

function inspect() {
  const entity = chosen();
  byId("entity-address").textContent = selectedEntity ? "#" + selectedEntity : "";
  byId("position-reading").textContent = entity ?
    "Position (" + entity.x.toFixed(3) + ", " + entity.y.toFixed(3) + ")" :
    selectedEntity ? "This entity is absent at this tick." : "Select an entity in the dish.";
  // Only maintain the potentially long list when the inspector is open.
  if (!inspector.open) return;
  const list = snapshot.entities;
  if (entitySelect.options.length!==list.length+1 || list.some((e,i)=>Number(entitySelect.options[i+1].value)!==e.id)) {
    const choices=document.createDocumentFragment();
    choices.append(new Option("Select an entity",""));
    for (const e of list) choices.append(new Option("Entity " + e.id, String(e.id)));
    entitySelect.replaceChildren(choices);
  }
  entitySelect.disabled=!list.length;
  entitySelect.value = entity ? String(entity.id) : "";
  showReadings(byId("entity-reading"), entity ? [
    ["Feeding radius",entity.r], ["Age in ticks",snapshot.sample.tick-entity.bornAt,whole],
    ["Mass", entity.mass], ["Energy", entity.energy], ["Generation", entity.generation, whole],
    ["Parent", entity.parentId ?? "Founder", whole], ["Bias", entity.genes.b],
    ["Energy weight", entity.genes.wE], ["Error chance", entity.mutation.height, percent],
    ["Step half-width", entity.mutation.width],
    ...factorReadings(entity.factors ?? snapshot.settings.mutation),
  ] : []);
}

function focusEntity(id) {
  selectedEntity = id;
  if (id) inspector.open = true;
  inspect();
  drawDish();
}

function paint() {
  if (!snapshot) return;
  const {sample, settings, seed} = snapshot;
  byId("tick").textContent = whole.format(sample.tick);
  byId("population").textContent = display(sample.population);
  byId("reproduction").textContent = display(sample.recentBirths) + " / " + display(sample.recentAttempts);
  byId("efficiency").textContent = display(sample.efficiency, percent);
  byId("mean-height").textContent = display(sample.meanMutationHeight, percent);
  byId("mean-width").textContent = display(sample.meanMutationWidth, compact);
  byId("dish-size").textContent = "R " + settings.setup.radius + " · " + display(sample.pelletCount) + " pellets";
  byId("food-stock").textContent = display(sample.foodStock,compact);
  byId("birth-rate").textContent = display(sample.birthsPerTick,compact);
  const mode = inheritanceNames[settings.mutation.factorInheritance];
  byId("factor-mode").textContent = mode + (sample.medianFactors ? " · Population medians" : "");
  const warning = byId("factor-warning");
  let limits = 0;
  if (sample.medianFactors) {
    for (const {factors} of snapshot.entities) {
      for (const key of factorKeys) {
        if (factors[key] === Number.MAX_VALUE || factors[key] === 1 + Number.EPSILON) limits++;
      }
    }
  }
  warning.hidden = limits === 0;
  warning.textContent = limits ? display(limits) + " of " + display(4 * sample.population) +
    " inherited factors are at a numerical limit." : "";
  showReadings(byId("factor-readings"), sample.population ? factorReadings(sample) : []);
  byId("active-run").textContent = (reviewing() ? "Seed " : "Active seed ") + seed + " · " + mode + " · " +
    (settings.mutation.tightening === "shared" ? "Parent and daughter" : "Daughter only") +
    " · Stirring " + display(settings.params.leap, compact);
  if (byId("run-readings").parentElement.open) observe();
  inspect();
  drawDish();
  drawChart(sample);
}

worker.addEventListener("message", ({data}) => {
  switch (data.type) {
    case "frame":
      live = data;
      if (!reviewing()) snapshot = live;
      running = data.running;
      reason = data.reason;
      pending = false;
      setStatus();
      if (!reviewing()) paint();
      if (data.running) {
        const frame = data.frame;
        requestAnimationFrame(() => send("painted", {frame}));
      }
      break;
    case "past":
      if (data.id !== seekId || !reviewing() || loading) break;
      snapshot = data;
      editor.preview(snapshot);
      drawTimeline();
      paint();
      break;
    case "seeking":
      if (data.id === seekId && reviewing())
        viewState.textContent = "Replaying " + whole.format(data.tick) + " / " + whole.format(target);
      break;
    case "seek-error":
      if (data.id === seekId) {
        followLive();
        editor.note("Could not display this tick. " + data.message, true);
      }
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
      changeTicks = data.changeTicks;
      editor.setActiveMode(snapshot.settings.mutation.factorInheritance);
      editor.note("");
      fileStatus.textContent = "";
      loading = false;
      pending = false;
      selectedEntity = null; anchor={x:0,y:0}; zoom.value="1";
      if (data.loaded) {
        editor.showLoaded(snapshot.settings, snapshot.seed);
        if (data.playback) {
          if (Array.from(speed.options).some(option => option.value === String(data.playback.speed))) speed.value = data.playback.speed;
          if (Array.from(refresh.options).some(option => option.value === String(data.playback.refresh))) refresh.value = data.playback.refresh;
          if (Number.isSafeInteger(data.playback.pauseAt) && data.playback.pauseAt >= 0) pauseAt.value = data.playback.pauseAt;
          timing();
        }
        fileStatus.textContent = "Run restored at tick " + whole.format(snapshot.sample.tick) + "." +
          (live.first ? " History starts at the imported v0.8 tick " + whole.format(live.first) + "." : "");
      }
      setStatus();
      paint();
      break;
    case "tuned": {
      if (changeTicks.at(-1) !== data.tick) changeTicks.push(data.tick);
      const feeChanged = live.settings.params.reproductionCost !== data.settings.params.reproductionCost;
      editor.note("Live parameters applied after tick " + display(data.tick) + ".");
      live.settings = data.settings;
      drawTimeline();
      if (!reviewing() && feeChanged && metric.value === "sigmoid") drawChart(snapshot.sample);
      break;
    }
    case "settings":
      saveJson("continuous-settings.json", data.settings);
      break;
    case "saved":
      saveJson("continuous-run-" + data.saved.tick + ".json", data.saved);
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
step.addEventListener("click", () => reviewing() ? showTick(target + 1) : command("step"));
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
  focusEntity(Number(entitySelect.value) || null);
});
byId("inspector").addEventListener("toggle", () => {
  if (byId("inspector").open && snapshot) inspect();
});
byId("run-readings").parentElement.addEventListener("toggle", () => {
  if (snapshot && byId("run-readings").parentElement.open) observe();
});
function pointAt(event) {
  const box=dish.getBoundingClientRect();
  return {x:(event.clientX-box.left-geometry.cx)/geometry.scale,
          y:-(event.clientY-box.top-geometry.cy)/geometry.scale};
}

dish.addEventListener("click", event => {
  if (!geometry) return;
  const {x,y}=pointAt(event);
  const hits=[];
  for (const e of snapshot.entities) {
    const d=Math.hypot(x-e.x,y-e.y);
    if (d<=Math.max(e.r,7/geometry.scale)) hits.push({e,d});
  }
  hits.sort((a,b)=>a.d-b.d || a.e.id-b.e.id);
  if (hits.length) {
    const current=hits.findIndex(h=>h.e.id===selectedEntity);
    focusEntity(hits[(current+1)%hits.length].e.id);
  } else {
    if (Math.hypot(x,y)<=snapshot.settings.setup.radius) anchor={x,y};
    focusEntity(null);
  }
});
dish.addEventListener("keydown", event => {
  if (!snapshot) return;
  if (event.key==="Escape") { fitDish(); return; }
  const dir={ArrowLeft:-1,ArrowRight:1,ArrowUp:-1,ArrowDown:1}[event.key];
  const list=snapshot.entities;
  if (!dir || !list.length) return;
  event.preventDefault();
  const i=list.findIndex(e=>e.id===selectedEntity);
  focusEntity(list[i===-1 ? 0 : (i+dir+list.length)%list.length].id);
});
function fitDish() {
  zoom.value="1";
  anchor={x:0,y:0};
  if (snapshot) focusEntity(null);
}
byId("fit").onclick=fitDish;
for (const el of [byId("show-radii"),byId("show-food"),zoom]) {
  el.addEventListener("change",()=>{if(snapshot)drawDish();});
}

metric.addEventListener("change", () => { if (snapshot) drawChart(snapshot.sample); });
const resize = new ResizeObserver(() => {
  if (!snapshot) return;
  drawDish();
  drawChart(snapshot.sample);
});
resize.observe(dish);
resize.observe(chart);
byId("version").textContent = "v" + VERSION;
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
  return {ctx, width, height, ratio};
}

function drawDish() {
  const {ctx,width,height,ratio}=surface(dish);
  const {settings,pellets,entities}=snapshot;
  const R=settings.setup.radius, z=Number(zoom.value);
  const selected=chosen();
  if (selected) anchor={x:selected.x,y:selected.y};
  const scale=(Math.min(width,height)/2-14)*z/R;
  if (!(scale>0)) return;
  const cx=width/2-(z>1?anchor.x:0)*scale, cy=height/2+(z>1?anchor.y:0)*scale;
  geometry={cx,cy,scale};
  const X=x=>cx+x*scale, Y=y=>cy-y*scale;
  const arc=(x,y,r)=>{ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);};
  const boundary=R*scale;
  ctx.fillStyle="#0d1816";
  ctx.fillRect(0,0,width,height);
  const bg=ctx.createRadialGradient(cx,cy,0,cx,cy,boundary);
  bg.addColorStop(0,"#1b372e"); bg.addColorStop(.92,"#142c26"); bg.addColorStop(1,"#11241f");
  ctx.save();
  arc(cx,cy,boundary);ctx.fillStyle=bg;ctx.fill();ctx.clip();
  const nominal = 1 / settings.params.pelletsPerFood;
  if (byId("show-food").checked) {
    paintPellets(ctx, pellets, nominal, z, cx, cy, scale, boundary, ratio);
  }
  const rings=byId("show-radii").checked;
  ctx.lineWidth=1;
  ctx.fillStyle="rgba(116,229,169,.11)";
  ctx.strokeStyle="rgba(146,235,184,.48)";
  if (rings) for (const e of entities) {
    const x=X(e.x), y=Y(e.y), r=e.r*scale;
    if (x+r<0||y+r<0||x-r>width||y-r>height) continue;
    arc(x,y,r);ctx.fill();ctx.stroke();
  }
  ctx.restore();
  arc(cx,cy,boundary);ctx.strokeStyle="#65917d";ctx.lineWidth=1.5;ctx.stroke();
  if (z===1) {
    ctx.strokeStyle="#4a6b60"; ctx.lineWidth=1; ctx.beginPath();
    for(let i=0;i<60;i++) {
      const a=i*Math.PI/30, c=Math.cos(a),s=Math.sin(a), l=i%5?4:8;
      ctx.moveTo(cx+c*(boundary+2),cy+s*(boundary+2));
      ctx.lineTo(cx+c*(boundary+l),cy+s*(boundary+l));
    }
    ctx.stroke();
  }
  ctx.fillStyle="#a5efb9";ctx.strokeStyle="#12382c";ctx.lineWidth=1;
  for (const e of entities) {
    const x=X(e.x),y=Y(e.y);
    if (x< -6||y< -6||x>width+6||y>height+6) continue;
    arc(x,y,Math.max(1.9,Math.min(e.r*scale*.22,4.5)));ctx.fill();ctx.stroke();
  }
  if (selected) {
    const e=selected,x=X(e.x),y=Y(e.y);
    ctx.strokeStyle="#8be3ff";ctx.lineWidth=2;arc(x,y,e.r*scale);ctx.stroke();
    ctx.fillStyle="#8be3ff";arc(x,y,4);ctx.fill();
    const food=foodInReach(pellets,e);
    tip.textContent="#" + e.id + "   ·   Mass " + display(e.mass,compact) + "   ·   Energy " +
      display(e.energy,compact) + "   ·   Food in reach " + display(food,compact);
  } else {
    tip.textContent= selectedEntity ? "Entity #"+selectedEntity+" is absent at this tick. Select another to follow." :
      "Select an entity to follow it. Click again to cycle through overlaps.";
  }
  const target= Math.min(60,width*.14)/scale;
  const base=10**Math.floor(Math.log10(target));
  const unit=base*(target/base>=5?5:target/base>=2?2:1);
  ctx.strokeStyle="#b7cfc2";ctx.fillStyle="#b7cfc2";ctx.lineWidth=1;
  ctx.beginPath();ctx.moveTo(13,height-17);ctx.lineTo(13,height-12);
  ctx.lineTo(13+unit*scale,height-12);ctx.lineTo(13+unit*scale,height-17);ctx.stroke();
  ctx.font="11px ui-monospace,monospace";
  ctx.fillText(display(unit,compact),13,height-21);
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
  ctx.fillStyle = "rgba(183,238,173,.18)";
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
