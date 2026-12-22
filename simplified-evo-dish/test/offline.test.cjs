"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const {Simulation} = require("../model.cjs");
const {runReport} = require("../run.cjs");
const {runEvolution} = require("../evo-test.cjs");
const html = fs.readFileSync(path.join(__dirname,"../../Evo-Dish-Continuous.html"),"utf8");
const main = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const worker = JSON.parse(main.split("new Blob([")[1].split('], {type:"text/javascript"}')[0]);
test("offline scripts are self-contained and statically referenced controls exist",()=>{
  new vm.Script(main);new vm.Script(worker);
  assert.doesNotMatch(html,/<script[^>]+src=|<link rel="stylesheet"/);
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(new Set(ids).size,ids.length);
  for (const [,id] of main.matchAll(/byId\("([^"]+)"\)/g)) assert.ok(ids.includes(id),"missing "+id);
});
test("bundled worker shares the CLI trajectory, supports edits, save, restore, reset and pause",async()=>{
  const messages=[];
  const scope={crypto,TextEncoder,performance,structuredClone,setTimeout,clearTimeout,
    self:{},postMessage:data=>messages.push(structuredClone(data))};
  vm.runInNewContext(worker,scope);
  const send=async(type,body={})=>{
    messages.length=0;
    await scope.self.onmessage({data:structuredClone({type,...body})});
    for(const m of messages) assert.notEqual(m.type,"error",m.message);
  };
  const last=kind=>messages.findLast(m=>m.type===kind);
  const seed="offline-check",sim=new Simulation({seed});
  await send("new",{seed});
  assert.deepEqual(last("frame").entities,sim.entities);
  for(let i=0;i<5;i++){
    sim.step();await send("step");
    const f=last("frame");
    assert.deepEqual(f.entities,sim.entities); assert.deepEqual(f.pellets,sim.pellets);
    assert.equal(f.sample.foodStock,sim.foodStock);
  }
  await send("tune",{params:{foodSupply:28}});await send("save");
  const saved=JSON.parse(JSON.stringify(last("saved").saved));
  await send("step");const f=last("frame");
  await send("reset");assert.equal(last("frame").sample.tick,0);
  await send("load",{saved});await send("step");
  const resumed=last("frame");
  for (const k of ["entities","pellets","history","sample","totals"]) assert.deepEqual(f[k],resumed[k]);
  await send("timing",{speed:0,refresh:500,pauseAt:9});
  await send("run");
  await new Promise((resolve,reject)=>{
    const deadline=performance.now()+1500;
    function observe(){
      if(last("frame")?.reason==="checkpoint")return resolve();
      if(performance.now()>deadline)return reject(new Error("pause target was missed"));
      setTimeout(observe,5);
    }
    observe();
  });
  assert.equal(last("frame").sample.tick,9);assert.equal(last("frame").running,false);
});
test("headless reports agree and stop cleanly at extinction",()=>{
  const args={ticks:8,seed:"cli",id:2};
  const a=runReport(args),b=runEvolution(args);
  assert.equal(a.final.population,b.finalPopulation);
  assert.equal(a.windows[0].foodStock,b.windows[0].foodStock);
  assert.equal(a.totals.births,b.totals.births);
  const exit=runReport({...args,settings:{params:{suddenDeath:1}}});
  assert.equal(exit.extinctionTick,1);assert.equal(exit.ticks,1);
});
test("calibration runner emits matched histories with provisional settings",()=>{
  const {execFileSync}=require("node:child_process");
  const config=path.join(__dirname,"../../Continuous-01.evoset");
  const data=execFileSync(process.execPath,[path.join(__dirname,"../calibrate.cjs"),
    "--config",config,"--config",config,"--seeds","2","--ticks","3"],{encoding:"utf8"});
  const rows=data.trim().split("\n").map(line=>JSON.parse(line));
  assert.equal(rows.length,4);assert.equal(rows[0].seed,rows[1].seed);
  assert.notEqual(rows[1].seed,rows[2].seed);
  assert.deepEqual(rows[0].windows,rows[1].windows);
  assert.equal(rows[0].hatchTick,null);
  assert.equal(rows[0].birthsPerTick,rows[0].windows[0].births/3);
});
