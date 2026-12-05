import fs from 'node:fs'
import sharp from 'sharp'

// Keep the generated originals in assets. Ship only the downsampled RGBA artwork.
const dir='assets/'
const icons=['xiaoju','xiaoju-sleep','xiaoju-work']
for(const name of icons){
  const img=sharp(dir+name+'.png')
  if(!(await img.metadata()).hasAlpha)throw Error(name+' needs an alpha channel')
  await img.resize(384,384,{fit:'contain',background:'#00000000'}).webp({quality:96,alphaQuality:100}).toFile(dir+name+'.webp')
}
const sizes=[16,20,24,32,40,48,64,96,128,256]
const frames=await Promise.all(sizes.map(n=>sharp(dir+'xiaoju.png').resize(n,n).png().toBuffer()))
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
