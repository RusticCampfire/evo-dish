"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const {Simulation} = require("../model.cjs");
function unpack(values) {
  assert.ok(values instanceof Float64Array);
  return Array.from({length:values.length / 3}, (_,i) => ({
    x:values[3*i], y:values[3*i+1], food:values[3*i+2],
  }));
}
const {runReport} = require("../run.cjs");
const {runEvolution} = require("../evo-test.cjs");
const html = fs.readFileSync(path.join(__dirname,"../../Evo-Dish-Continuous.html"),"utf8");
const main = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const worker = JSON.parse(main.split("new Blob([")[1].split('], {type:"text/javascript"}')[0]);
test("offline scripts are self-contained and statically referenced controls exist",()=>{
  new vm.Script(main);new vm.Script(worker);
  assert.doesNotMatch(html,/<script[^>]+src=|<link rel="stylesheet"/);
  assert.match(html, /<link id="favicon" rel="icon" type="image\/png" sizes="64x64">/);
  assert.doesNotMatch(html, /F per pellet|describeFood|Tighten after success|Parent and daughter/);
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
  assert.equal(last("frame").settings.params.pelletsPerFood,10);
  assert.deepEqual(last("frame").entities,sim.entities);
  for(let i=0;i<5;i++){
    sim.step();await send("step");
    const f=last("frame");
    assert.deepEqual(f.entities,sim.entities); assert.deepEqual(unpack(f.pellets),sim.pellets);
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

test("the offline viewer can seek while running and return live without modifying the trajectory",async()=>{
  const frames=[], past=[];
  const scope={crypto,TextEncoder,performance,structuredClone,setTimeout,clearTimeout,
    self:{},postMessage:msg=>{
      if(msg.type==="error" || msg.type==="seek-error") throw Error(msg.message);
      if(msg.type==="frame")frames.push(structuredClone(msg));
      if(msg.type==="past")past.push(structuredClone(msg));
    }};
  vm.runInNewContext(worker,scope);
  const send=(type,body={})=>scope.self.onmessage({data:structuredClone({type,...body})});
  const until=async condition=>{
    const limit=performance.now()+5000;
    while(!condition()){
      if(performance.now()>limit)throw Error("Worker stalled");
      await new Promise(resolve=>setTimeout(resolve,5));
    }
  };
  const seed="running-replay";
  const settings={setup:{founders:5,radius:1},params:{foodSupply:1,suddenDeath:0,persistence:0,connectionCost:0}};
  const control=new Simulation({settings,seed});
  await send("new",{seed,settings});
  for(let i=0;i<15;i++)await send("step");
  const expected=frames[7];
  await send("timing",{speed:0,refresh:0,pauseAt:18});
  await send("run");
  await until(()=>frames.at(-1).wait);
  await send("seek",{tick:7,id:1});
  await until(()=>past.length);
  for(const key of ["settings","entities","pellets","sample","totals","latest","history"])
    assert.deepEqual(past[0][key],expected[key]);
  await send("live");
  for(const tick of [16,17]){
    await until(()=>frames.at(-1).sample.tick===tick);
    await send("painted",{frame:frames.at(-1).frame});
  }
  await until(()=>frames.at(-1).reason==="checkpoint");
  for(let t=0;t<18;t++)control.step();
  assert.deepEqual(frames.at(-1).entities,control.entities);
  assert.deepEqual(unpack(frames.at(-1).pellets),control.pellets);
});

test("timed views skip stale frames, transfer only display data and always deliver the final tick", async()=>{
  const results=[], timers=new Map();
  let time=0, serial=0;
  const scope={crypto,TextEncoder,structuredClone,self:{},performance:{now:()=>time+=10},
    setTimeout:fn=>{timers.set(++serial,fn);return serial;}, clearTimeout:id=>timers.delete(id),
    postMessage(data, transfer) {
      const received=structuredClone(data,{transfer});
      if (data.type==="frame" || data.type==="past") {
        assert.equal(transfer.length,1);
        assert.equal(data.pellets.byteLength,0);
        assert.equal(received.pellets.length,3*received.sample.pelletCount);
      }
      assert.notEqual(data.type,"error",data.message);
      results.push(received);
    }};
  vm.runInNewContext(worker,scope);
  const send=(type,body={})=>scope.self.onmessage({data:{type,...body}});
  const frames=()=>results.filter(m=>m.type==="frame");
  function runPump() {
    assert.equal(timers.size,1);
    const [key, fn]=timers.entries().next().value;
    timers.delete(key);fn();
  }
  const seed="delayed-display", settings={params:{pelletsPerFood:10}};
  const control=new Simulation({settings,seed});
  await send("new",{seed,settings});
  await send("timing",{speed:0,refresh:1,pauseAt:9});
  await send("run");
  for(let i=0;i<5;i++)runPump();
  assert.deepEqual(frames().map(f=>f.sample.tick),[0,1]);
  const first=frames().at(-1).frame;
  await send("painted",{frame:first});
  assert.deepEqual(frames().map(f=>f.sample.tick),[0,1,5]);
  await send("painted",{frame:first}); // old acknowledgement cannot release a newer frame
  for(let i=0;i<4;i++)runPump();
  assert.deepEqual(frames().map(f=>f.sample.tick),[0,1,5,9]);
  const end=frames().at(-1);
  assert.equal(end.reason,"checkpoint");
  assert.equal(end.running,false);
  for(let i=0;i<9;i++)control.step();
  assert.deepEqual(unpack(end.pellets),control.pellets);
  await send("save");
  assert.deepEqual(results.at(-1).saved.state,control.checkpoint());
  await send("seek",{id:12,tick:0});
  assert.equal(results.at(-1).type,"past");
  assert.equal(timers.size,0);
});

test("offline worker accepts live mutation edits while running and restores a paused intervention",async()=>{
  const messages=[],timers=new Map();
  let nextId=0;
  const scope={crypto,TextEncoder,performance,structuredClone,self:{},
    setTimeout:fn=>{timers.set(++nextId,fn); return nextId;},clearTimeout:id=>timers.delete(id),
    postMessage:data=>messages.push(structuredClone(data))};
  vm.runInNewContext(worker,scope);
  const send=async(type,body={})=>{
    await scope.self.onmessage({data:structuredClone({type,...body})});
    assert.ok(!messages.some(m=>m.type==="error" || m.type==="seek-error"));
  };
  const last=kind=>messages.findLast(m=>m.type===kind);
  await send("new",{seed:"live mutation"});
  await send("step");
  const original=last("frame");
  await send("run");
  const mutation={minHeight:1,minWidth:4,
    widenHeight:1.2,widenWidth:1.3,tightenHeight:1.4,tightenWidth:1.5};
  await send("tune",{mutation});
  const edited=last("frame");
  assert.equal(edited.running,true);
  assert.equal(edited.sample.tick,original.sample.tick);
  assert.equal(edited.sample.meanMutationHeight,1);
  assert.equal(edited.sample.meanMutationWidth,4);
  assert.deepEqual(edited.settings.mutation,{...original.settings.mutation,...mutation});
  await send("pause");
  await send("tune",{params:{leap:0},mutation:{minHeight:.01,minWidth:.2}});
  await send("save");
  const saved=last("saved").saved;
  await send("step");
  const expected=last("frame");
  await send("load",{saved});
  assert.deepEqual(last("replaced").changeTicks,[1]);
  assert.deepEqual(last("frame").entities,edited.entities);
  await send("step");
  assert.deepEqual(last("frame").entities,expected.entities);
  await send("seek",{tick:0,id:1});
  assert.deepEqual(last("past").settings,original.settings);
  await send("seek",{tick:1,id:2});
  assert.deepEqual(last("past").entities,edited.entities);
  assert.deepEqual(last("past").settings,saved.state.settings);
});
