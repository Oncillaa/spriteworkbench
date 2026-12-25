import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {
  LIMITS, STARTER_GRID, inspectPng, makeGrid, rectFor, frameAt, suggestedGrid, toggleFrame,
  moveFrame, loopIndex, contactLayout, coordinates,
} from '../core.mjs';

const size = {width:212,height:108};
const grid = makeGrid(size,STARTER_GRID);

function fixture(w,h,{before=[],after=[],pixelBytes=null,depth=8,color=6,interlace=0}={}) {
  const signature = Buffer.from([137,80,78,71,13,10,26,10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w,0); ihdr.writeUInt32BE(h,4);
  ihdr[8]=depth; ihdr[9]=color; ihdr[12]=interlace;
  function chunk(name,body) {
    const len=Buffer.alloc(4), crc=Buffer.alloc(4), type=Buffer.from(name);
    len.writeUInt32BE(body.length);
    let acc=0xffffffff;
    for (const byte of Buffer.concat([type,body])) {
      acc^=byte;
      for(let bit=0;bit<8;bit++) acc=(acc>>>1)^(acc&1?0xedb88320:0);
    }
    crc.writeUInt32BE((acc^0xffffffff)>>>0);
    return Buffer.concat([len,type,body,crc]);
  }
  return Buffer.concat([
    signature,chunk('IHDR',ihdr),...before.map(([n,b])=>chunk(n,b)),
    chunk('IDAT',deflateSync(Buffer.alloc(pixelBytes??((4*w+1)*h)))),
    ...after.map(([n,b])=>chunk(n,b)),chunk('IEND',Buffer.alloc(0)),
  ]);
}

test('reads exact dimensions with ancillary chunks and a nonzero buffer offset',()=>{
  const padded=Buffer.concat([Buffer.alloc(14),fixture(2,5,{before:[['tEXt',Buffer.from('Label\0Test')]]})]);
  assert.deepEqual(inspectPng(padded.subarray(14)),{width:2,height:5});
});
test('rejects mislabeled bytes, truncated PNG, corrupt chunk and trailing data',()=>{
  const good=fixture(2,3);
  assert.throws(()=>inspectPng(Buffer.from('<html>not a PNG</html>')), /not a PNG/);
  assert.throws(()=>inspectPng(good.subarray(0,good.length-4)),/incomplete|truncated/);
  const bad=Buffer.from(good); bad[46]^=16;
  assert.throws(()=>inspectPng(bad),/damaged data/);
  assert.throws(()=>inspectPng(Buffer.concat([good,Buffer.from([0])])),/end marker/);
});
test('rejects APNG, unknown critical chunks, and indexed PNG without palette',()=>{
  assert.throws(()=>inspectPng(fixture(1,1,{before:[['acTL',Buffer.alloc(8)]]})),/Animated PNG/);
  assert.throws(()=>inspectPng(fixture(1,1,{before:[['ABCD',Buffer.alloc(1)]]})),/unknown required/);
  assert.throws(()=>inspectPng(fixture(1,1,{color:3})),/image data is malformed/);
});
test('rejects invalid headers and enforces source memory limits before decoding',()=>{
  assert.throws(()=>inspectPng(fixture(4097,1,{pixelBytes:1})),/width/);
  assert.throws(()=>inspectPng(fixture(4096,4096,{pixelBytes:1})),/pixels/);
  assert.throws(()=>inspectPng(fixture(0,1,{pixelBytes:1})),/width/);
  assert.throws(()=>inspectPng(fixture(1,1,{depth:4})),/header/);
  assert.throws(()=>inspectPng(new Uint8Array(LIMITS.sourceBytes+1)),/8 MiB/);
});
test('rejects noncontiguous image data and palette duplication',()=>{
  assert.throws(()=>inspectPng(fixture(1,1,{after:[['tEXt',Buffer.from('x\0y')],['IDAT',Buffer.alloc(1)]]})),/image data/);
  assert.throws(()=>inspectPng(fixture(1,1,{before:[['PLTE',Buffer.alloc(3)],['PLTE',Buffer.alloc(3)]]})),/palette/);
});
test('accepts standard interlaced and indexed header layout',()=>{
  assert.deepEqual(inspectPng(fixture(1,1,{interlace:1})),{width:1,height:1});
  assert.deepEqual(inspectPng(fixture(3,2,{color:3,before:[['PLTE',Buffer.alloc(6)]]})),{width:3,height:2});
});
test('slices offset and gaps in reading order, no partial cells',()=>{
  assert.equal(grid.count,8);
  assert.equal(grid.columns,4);
  assert.equal(grid.rows,2);
  assert.deepEqual(rectFor(grid,4),{id:4,x:4,y:56,width:48,height:48});
  assert.deepEqual(rectFor(grid,7),{id:7,x:160,y:56,width:48,height:48});
  assert.equal(rectFor(grid,8),null);
  const odd=makeGrid({width:99,height:101},{width:20,height:30,offsetX:4,offsetY:3,gapX:2,gapY:5});
  assert.equal(odd.count,8);
});
test('hit test excludes margins, between-frame padding, and edge endpoints',()=>{
  assert.equal(frameAt(grid,3.99,4),null);
  assert.equal(frameAt(grid,4,4),0);
  assert.equal(frameAt(grid,51.99,51.99),0);
  assert.equal(frameAt(grid,52,4),null);
  assert.equal(frameAt(grid,56,4),1);
  assert.equal(frameAt(grid,160,56),7);
  assert.equal(frameAt(grid,208,104),null);
  assert.equal(frameAt(grid,Infinity,4),null);
});
test('grid validation rejects empty, dense, negative and fractional grids',()=>{
  assert.throws(()=>makeGrid(size,{...STARTER_GRID,offsetX:210}),/No complete/);
  assert.throws(()=>makeGrid(size,{width:1,height:1,offsetX:0,offsetY:0,gapX:0,gapY:0}),/too dense/);
  assert.throws(()=>makeGrid(size,{...STARTER_GRID,width:48.2}),/whole number/);
  assert.throws(()=>makeGrid(size,{...STARTER_GRID,gapX:-1}),/whole number/);
});
test('suggested initial grids remain usable at unusual image dimensions',()=>{
  for (const image of [{width:1,height:1},{width:255,height:497},{width:4096,height:1024},{width:1366,height:768}])
    assert.ok(makeGrid(image,suggestedGrid(image)).count>=1);
});
test('selection preserves click order and caps count',()=>{
  assert.deepEqual(toggleFrame([4,1],3,6),[4,1,3]);
  assert.deepEqual(toggleFrame([4,1,3],1,6),[4,3]);
  const list=Array.from({length:256},(_,i)=>i);
  assert.throws(()=>toggleFrame(list,256,500),/256 frames/);
  assert.throws(()=>toggleFrame([],-1,4),/Frame index/);
});
test('reordering is immutable; invalid positions leave order unchanged',()=>{
  const list=[0,7,3,6];
  assert.deepEqual(moveFrame(list,0,3),[7,3,6,0]);
  assert.deepEqual(moveFrame(list,1,0),[7,0,3,6]);
  assert.deepEqual(moveFrame(list,0,-1),list);
  assert.deepEqual(moveFrame(list,0,9),list);
  assert.deepEqual(list,[0,7,3,6]);
});
test('elapsed-time loop indexes wrap cleanly',()=>{
  assert.equal(loopIndex(0,8,8,2),2);
  assert.equal(loopIndex(124,8,8,2),2);
  assert.equal(loopIndex(125,8,8,2),3);
  assert.equal(loopIndex(875,8,8,2),1);
  assert.equal(loopIndex(8000,8,8,2),2);
  assert.equal(loopIndex(100,8,0),0);
});
test('JSON stores exact coordinates but excludes local filename',()=>{
  const json=coordinates({...size,name:'user-input-private.png'},grid,[5,0],12);
  assert.equal(json.schema,'spriteworkbench.frames.v1');
  assert.deepEqual(json.image,size);
  assert.equal(json.animation.fps,12);
  assert.deepEqual(json.frames,[
    {id:5,x:56,y:56,width:48,height:48},{id:0,x:4,y:4,width:48,height:48},
  ]);
  assert.throws(()=>coordinates(size,grid,[],8),/Sequence length/);
  assert.throws(()=>coordinates(size,grid,[0,0],8),/Duplicate frame/);
  assert.throws(()=>coordinates(size,grid,[9],8),/invalid frame/);
  assert.throws(()=>coordinates(size,grid,[0],31),/FPS/);
  assert.ok(!JSON.stringify(json).includes('user-input'));
});
test('contact layout is compact, bounded and rejects over-budget output',()=>{
  const layout=contactLayout(grid,[7,2,4,0,1]);
  assert.ok(layout.cols*layout.rows>=5);
  assert.equal(layout.width,48*layout.cols);
  assert.equal(layout.height,48*layout.rows);
  const large=makeGrid({width:4096,height:1024},{width:4096,height:1024,offsetX:0,offsetY:0,gapX:0,gapY:0});
  assert.deepEqual(contactLayout(large,[0]),{width:4096,height:1024,cols:1,rows:1});
  assert.throws(()=>contactLayout({count:2,width:4096,height:1000,offsetX:0,offsetY:0,strideX:4096,strideY:1000,columns:1},[0,1]),/too large/);
});
