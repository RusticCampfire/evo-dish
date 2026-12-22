"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {execFileSync, spawnSync} = require("node:child_process");
const {mkdtempSync, writeFileSync, readFileSync, rmSync} = require("node:fs");
const {tmpdir} = require("node:os");
const {join} = require("node:path");
const runner = join(__dirname, "..", "run.cjs");
test("CLI reads only the new preset format and reproduces the JSON report", t => {
  const dir = mkdtempSync(join(tmpdir(), "simplified-evo-"));
  t.after(() => rmSync(dir, {recursive:true, force:true}));
  const config = join(dir, "test.evoset"), out = join(dir, "result.json");
  const preset = {format:"evo-dish-continuous-preset",version:7,name:"Test",
    settings:{setup:{radius:1,founders:3},params:{foodSupply:4,pelletCount:8},
      mutation:{height:.55,width:2,minHeight:.002,minWidth:.2,factorInheritance:"fixed",widenHeight:1.1,widenWidth:1.1,tightenHeight:1.1,tightenWidth:1.1,tightening:"shared"}}};
  writeFileSync(config,JSON.stringify(preset));
  const args=[runner,"--config",config,"--seed","42","--ticks","10","--growth",".15","--leap","1"];
  execFileSync(process.execPath,[...args,"--out",out]);
  const saved=readFileSync(out,"utf8");
  assert.equal(execFileSync(process.execPath,args,{encoding:"utf8"}),saved);
  const r=JSON.parse(saved);
  assert.equal(r.version,"0.9.0");
  assert.deepEqual(r.settings.mutation,preset.settings.mutation);
  assert.equal(r.settings.params.leap,1);
  writeFileSync(config,JSON.stringify({...preset,format:"petri-dish-preset",version:2}));
  assert.notEqual(spawnSync(process.execPath,[...args,"--out",out]).status,0);
  assert.equal(readFileSync(out,"utf8"),saved);
  writeFileSync(config,JSON.stringify({...preset,version:3}));
  assert.notEqual(spawnSync(process.execPath,[...args,"--out",out]).status,0);
  writeFileSync(config,JSON.stringify(preset.settings));
  assert.notEqual(spawnSync(process.execPath,[...args,"--out",out]).status,0);
  writeFileSync(config,JSON.stringify({schemaVersion:7,...preset.settings}));
  assert.equal(execFileSync(process.execPath,args,{encoding:"utf8"}),saved);
});
