/** Render the project's original square logo for install icons, using Node alone. */
import {writeFile} from 'node:fs/promises';
import {deflateSync} from 'node:zlib';
import {crc32} from '../core.mjs';

const polygon = [[4,11],[11,11],[11,4],[22,4],[22,11],[29,11],[29,18],[36,18],[36,29],[29,29],[29,36],[18,36],[18,29],[11,29],[11,22],[4,22]];
const pixels = [[13,13,120,169,232],[20,20,120,169,232],[20,13,43,74,117],[13,20,43,74,117]];
function inside(x,y) {
  let yes=false;
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++) {
    const [xa,ya]=polygon[i], [xb,yb]=polygon[j];
    if ((ya>y)!==(yb>y) && x<(xb-xa)*(y-ya)/(yb-ya)+xa) yes=!yes;
  }
  return yes;
}
function edge(x,y) {
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++) {
    const [xa,ya]=polygon[i], [xb,yb]=polygon[j];
    if (xa===xb && Math.abs(x-xa)<=.75 && y>=Math.min(ya,yb)-.75 && y<=Math.max(ya,yb)+.75) return true;
    if (ya===yb && Math.abs(y-ya)<=.75 && x>=Math.min(xa,xb)-.75 && x<=Math.max(xa,xb)+.75) return true;
  }
  return false;
}
function zone(x,y) {
  const tile = pixels.find(([a,b])=>x>=a&&x<a+7&&y>=b&&y<b+7);
  if(tile) return tile.slice(2);
  if(edge(x,y)) return [113,153,212];
  if(inside(x,y)) return [20,30,46];
  return [12,16,24];
}
function chunk(type,payload) {
  const len=Buffer.alloc(4), end=Buffer.alloc(4), data=Buffer.concat([Buffer.from(type),payload]);
  len.writeUInt32BE(payload.length); end.writeUInt32BE(crc32(data));
  return Buffer.concat([len,data,end]);
}
for (const size of [192,512]) {
  const width=3*size+1;
  const raw=Buffer.alloc(width*size);
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const rgb=zone((x+.5)/size*56-8,(y+.5)/size*56-8);
    raw.set(rgb,y*width+1+x*3);
  }
  const header=Buffer.alloc(13);
  header.writeUInt32BE(size,0); header.writeUInt32BE(size,4); header[8]=8; header[9]=2;
  const out=Buffer.concat([
    Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0)),
  ]);
  await writeFile(new URL(`../assets/install-${size}.png`,import.meta.url),out);
}
