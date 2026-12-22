"use strict";

// Run chosen Evosets against the same seed panel. No ranking or score is imposed.
const {parseArgs} = require("node:util");
const {readFileSync,writeFileSync} = require("node:fs");
const {join,basename} = require("node:path");
const {settingsFromFile}=require("./settings.cjs");
const {runEvolution}=require("./evo-test.cjs");
function summarize(r, runtimeMs) {
  const ticks=r.ticks, t=r.totals, end=r.windows.at(-1), perTick=x=>ticks?x/ticks:null;
  return {seed:r.seed, ticks, extinct:r.extinct, finalPopulation:r.finalPopulation,
    hatchTick:r.hatchTick, finalWindowEfficiency:end?.efficiency ?? null,
    birthsPerTick:perTick(t.births), foodConsumedPerTick:perTick(t.foodConsumed),
    feedingEntitiesPerTick:perTick(t.fed), contestedClaimsPerTick:perTick(t.contestedClaims),
    wallHitFraction:t.stirs?t.wallHits/t.stirs:null,
    finalStock:end?.foodStock ?? null, finalPellets:end?.pellets ?? null,
    runtimeMs, ticksPerSecond:runtimeMs>0?ticks*1000/runtimeMs:null};
}
function main() {
  const {values}=parseArgs({options:{
    config:{type:"string",multiple:true}, ticks:{type:"string",default:"25000"},
    seeds:{type:"string",default:"5"}, prefix:{type:"string",default:"continuous-01-"},
    out:{type:"string"},help:{type:"boolean",short:"h"}
  }});
  if (values.help) return console.log("node calibrate.cjs [--config FILE ...] [--seeds 5] [--ticks 25000] [--prefix NAME] [--out NEWFILE]");
  const ticks=Number(values.ticks),seeds=Number(values.seeds);
  if (![ticks,seeds].every(n=>Number.isSafeInteger(n)&&n>=1)) throw new RangeError("Use positive whole ticks and seeds.");
  const configs=(values.config ?? [join(__dirname,"../Continuous-01.evoset")]).map(file=>
    ({name:basename(file),settings:settingsFromFile(JSON.parse(readFileSync(file,"utf8")))}));
  if(values.out)writeFileSync(values.out,"",{flag:"wx"});
  for(let id=1; id<=seeds; id++) for(const {name,settings} of configs){
    const seed=values.prefix+String(id).padStart(3,"0");
    const start=performance.now();
    const r=runEvolution({settings,seed,ticks,id});
    const result={evoset:name,engine:r.version,settings:r.settings,requestedTicks:ticks,
      ...summarize(r,performance.now()-start),windows:r.windows};
    const line=JSON.stringify(result)+"\n";
    if(values.out) {
      writeFileSync(values.out,line,{flag:"a"});
      console.error(name,seed,r.ticks,"ticks",r.extinct?"extinct":"alive","hatch",r.hatchTick);
    } else process.stdout.write(line);
  }
}
if(require.main===module)try{main()}catch(e){console.error(e.message);process.exitCode=1}
module.exports={summarize};
