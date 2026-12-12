import {build} from 'esbuild'
import sharp from 'sharp'
import fs from 'node:fs'
const client=(await build({entryPoints:['companion/mobile.mjs'],platform:'browser',bundle:true,minify:true,write:false})).outputFiles[0].text
const assets={client,page:fs.readFileSync('companion/mobile.html','utf8'),license:fs.readFileSync('node_modules/tweetnacl/LICENSE','utf8'),
 manifest:JSON.stringify({name:'TechCode 手机接力',short_name:'TechCode',start_url:'/',display:'standalone',theme_color:'#bc1929',
   icons:[{src:'/icon.png',sizes:'512x512',type:'image/png'}]}),
 icon:(await sharp('assets/xiaohong.png').resize(512,512).png({palette:true}).toBuffer()).toString('base64')}
const worker=(await build({entryPoints:['companion/worker.mjs'],bundle:true,format:'esm',write:false,external:['cloudflare:workers'],
 plugins:[{name:'assets',setup(b){
   b.onResolve({filter:/generated\.mjs$/},()=>({namespace:'ui',path:'ui'}))
   b.onLoad({filter:/.*/,namespace:'ui'},()=>({contents:Object.entries(assets).map(([k,v])=>'export const '+k+'='+JSON.stringify(v)).join(';\n')}))
 }}]})).outputFiles[0]
fs.mkdirSync('build/companion',{recursive:true})
fs.writeFileSync('build/companion/worker.mjs',worker.contents)
