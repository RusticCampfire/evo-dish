"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {packPellets, foodInReach, createPelletPainter} = require("../../docs/dish-pellets.mjs");

test("pellet display keeps exact positions, values, order and feeding boundaries",()=>{
  const points=[{x:1,y:0,food:.1},{x:0,y:0,food:.03},{x:1+Number.EPSILON,y:0,food:4}];
  const packed=packPellets(points);
  assert.deepEqual([...packed],points.flatMap(p=>[p.x,p.y,p.food]));
  assert.equal(foodInReach(packed,{x:0,y:0,r:1}),.1+.03);
  assert.equal(foodInReach(packPellets([]),{x:0,y:0,r:1}),0);
  packed.fill(0);
  assert.equal(points[0].food,.1);
});

test("dense layers preserve overlapped dots, clip the viewport and refresh only on changes",()=>{
  let uploads=0, draws=0, arcs=0, image;
  const layer={getContext:()=>({
    createImageData:(width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)}),
    putImageData:buffer=>{uploads++;image=buffer;},
  })};
  const painter=createPelletPainter(()=>layer);
  const ctx={canvas:{width:24,height:24},save(){},restore(){},setTransform(){},
    drawImage(){draws++;},beginPath(){},arc(){arcs++;},fill(){}};
  const cells=Array.from({length:4096},()=>({x:-50,y:0,food:1}));
  cells[0]={x:-12.25,y:0,food:1}; // partial dot on the left edge
  cells[1]=cells[2]={x:0,y:0,food:1};
  cells[4095]={x:6,y:0,food:1}; // last point must still appear
  const packed=packPellets(cells);
  const draw=(values,cx=12)=>painter(ctx,values,1,1,cx,12,1,50,1);
  const alpha=(x,y)=>image.data[4*(image.width*y+x)+3];
  draw(packed);
  assert.ok(alpha(0,12)>0 && alpha(12,12)>0 && alpha(18,12)>0);
  for(let y=0;y<24;y++)assert.equal(alpha(23,y),0);
  draw(packed);
  assert.equal(uploads,1);assert.equal(draws,2);assert.equal(arcs,0);
  draw(packed,9);assert.equal(uploads,2);
  draw(packed.slice());assert.equal(uploads,3);
  draw(packPellets([{x:0,y:0,food:1}]));
  assert.equal(arcs,1);
});
