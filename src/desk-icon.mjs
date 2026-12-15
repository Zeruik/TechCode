// 128 px straight-alpha PNG in an ICO. No downloaded resources or user SVG.
import fs from 'node:fs'
import {deflateSync,crc32} from 'node:zlib'
import {inside} from './paths.mjs'
import {hash,known,requireOk} from './desk-templates.mjs'
const word=v=>{const b=Buffer.alloc(4);b.writeUInt32BE(v);return b}
function chunk(name,data){
  const bytes=Buffer.concat([Buffer.from(name),data])
  return Buffer.concat([word(data.length),bytes,word(crc32(bytes))])
}
function shape(kind,x,y){
  if(x<25||x>103||y<30||y>98)return false
  if(x<31||x>97||y<36||y>92)return true
  if(kind==='table')return Math.abs(x-52)<3||Math.abs(y-56)<3||Math.abs(y-74)<3||y<51
  if(kind==='list')return (x>38&&x<45||x>51&&x<91)&&Math.abs((y-38)%17-8)<3
  return (x-48)**2+(y-50)**2<64||y<=86&&x>37&&x<91&&(y>=Math.abs(x-52)*1.11+69||y>=Math.abs(x-74)*1.3+56)
}
function makeIcon(kind){
  const b=Buffer.alloc((128*4+1)*128)
  for(let y=0;y<128;y++)for(let x=0;x<128;x++){
    const r=Math.hypot(Math.max(Math.abs(x-63.5)-35,0),Math.max(Math.abs(y-63.5)-35,0))
    const alpha=Math.min(1,Math.max(0,26-r))
    const v=shape(kind,x,y)
    const fade=1-(x+y)/1000
    const i=(128*4+1)*y+1+x*4
    b[i]=v?255:229*fade;b[i+1]=v?252:40*fade;b[i+2]=v?250:51*fade;b[i+3]=255*alpha
  }
  const png=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.from('00000080000000800806000000','hex')),
    chunk('IDAT',deflateSync(b)),chunk('IEND',Buffer.alloc(0))])
  const ico=Buffer.alloc(22)
  ico[2]=ico[4]=ico[10]=1;ico[6]=ico[7]=128;ico[12]=32
  ico.writeUInt32LE(png.length,14);ico.writeUInt32LE(22,18)
  return Buffer.concat([ico,png])
}
export function localIcon(dir,kind){
  requireOk(known(kind))
  const data=makeIcon(kind),digest=hash(data)
  const p=inside(dir,kind+'-'+digest.slice(0,12)+'.ico',true)
  if(!fs.existsSync(p))fs.writeFileSync(p,data,{mode:0o600,flag:'wx'})
  requireOk(fs.statSync(p).size===data.length&&hash(fs.readFileSync(p))===digest)
  return p
}
