import fs from 'node:fs'
import sharp from 'sharp'

// Keep the generated originals in assets. Ship only the downsampled RGBA artwork.
const dir='assets/'
const icons=['xiaohong','xiaoju','xiaoju-sleep','xiaoju-work']
for(const name of icons){
  const img=sharp(dir+name+'.png')
  if(!(await img.metadata()).hasAlpha)throw Error(name+' needs an alpha channel')
  await img.resize(384,384,{fit:'contain',background:'#00000000'}).webp({quality:96,alphaQuality:100}).toFile(dir+name+'.webp')
}
const sizes=[16,20,24,32,40,48,64,96,128,256]
const frames=await Promise.all(sizes.map(n=>sharp(dir+'xiaohong.png').resize(n,n).png().toBuffer()))
const hdr=Buffer.alloc(6+sizes.length*16)
hdr.writeUInt16LE(1,2)
hdr.writeUInt16LE(sizes.length,4)
let offset=hdr.length
for(const [i,dim] of sizes.entries()){
  const p=6+i*16
  hdr[p]=hdr[p+1]=dim%256
  hdr.writeUInt16LE(1,p+4)
  hdr.writeUInt16LE(32,p+6)
  hdr.writeUInt32LE(frames[i].length,p+8)
  hdr.writeUInt32LE(offset,p+12)
  offset+=frames[i].length
}
fs.writeFileSync(dir+'techcode.ico',Buffer.concat([hdr,...frames]))
fs.writeFileSync(dir+'installer.png',frames.at(-1))
// Wizard artwork is compiled from the same mascot and fixed vector decoration.
const banner=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="492" height="942" viewBox="0 0 492 942">
  <defs><linearGradient id="red" x2="0.7" y2="1"><stop stop-color="#400d22"/><stop offset=".58" stop-color="#932235"/><stop offset="1" stop-color="#ce4440"/></linearGradient></defs>
  <rect width="492" height="942" fill="url(#red)"/>
  <g fill="none" stroke="#ffb5a8" stroke-opacity=".32" stroke-width="2">
    <path d="M65 210h255q38 0 38-38V89h134M64 819h98q29 0 47 20l20 20q17 20 45 20h218M0 769h141q29 0 48 20l46 48q17 20 45 20h212"/>
    <circle cx="57" cy="210" r="8"/><circle cx="56" cy="819" r="8"/>
  </g>
  <g fill="#fff4e6"><path d="m83 422 4 11 11 4-11 4-4 12-4-12-11-4 11-4z"/><path d="m392 334 3 8 8 3-8 3-3 8-3-8-8-3 8-3z"/></g>
  <text x="246" y="627" font-size="59" font-family="Segoe UI,Arial,sans-serif" font-weight="700" text-anchor="middle" fill="#fff5e8">TechCode</text>
</svg>`)
await sharp(banner).composite([{input:await sharp(dir+'xiaohong.png').resize(242,242).png().toBuffer(),left:125,top:313}]).png().toFile(dir+'setup.png')
