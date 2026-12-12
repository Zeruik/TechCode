import {build} from 'esbuild'
import sharp from 'sharp'
import fs from 'node:fs'
const client=(await build({entryPoints:['companion/mobile.mjs'],platform:'browser',target:['safari16','chrome100'],bundle:true,minify:true,write:false,
  footer:{js:"if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).catch(()=>{});"}})).outputFiles[0].text
const social=async(size,factor=0.78)=>{
  const width=Math.round(size*factor)
  const logo=await sharp('assets/xiaohong.png').resize(width,width,{fit:'contain',background:'#00000000'}).png().toBuffer()
  return (await sharp({create:{width:size,height:size,channels:3,background:'#fff4ee'}})
    .composite([{input:logo,gravity:'center'}]).png({palette:true}).toBuffer()).toString('base64')
}
const assets={client,page:fs.readFileSync('companion/mobile.html','utf8'),sw:fs.readFileSync('companion/sw.js','utf8'),
 license:['TweetNaCl.js',fs.readFileSync('node_modules/tweetnacl/LICENSE','utf8'),'jsQR 1.4.0',fs.readFileSync('companion/node_modules/jsqr/LICENSE','utf8')].join('\n\n'),
 manifest:JSON.stringify({id:'/',scope:'/',lang:'zh-CN',name:'TechCode 手机接力',short_name:'TechCode',start_url:'/',display:'standalone',
   description:'配对已授权的电脑，查看对话、继续本机任务并核对文件。',background_color:'#fcf9f7',theme_color:'#bc1929',
   icons:[{src:'/icon-192.png',sizes:'192x192',type:'image/png',purpose:'any'},
     {src:'/icon-512.png',sizes:'512x512',type:'image/png',purpose:'any'},
     {src:'/maskable.png',sizes:'512x512',type:'image/png',purpose:'maskable'}]}),
 apple:await social(180),small:await social(192),large:await social(512),mask:await social(512,0.57),
 icon:(await sharp('assets/xiaohong.png').resize(512,512).png({palette:true}).toBuffer()).toString('base64')}
const worker=(await build({entryPoints:['companion/worker.mjs'],bundle:true,format:'esm',write:false,external:['cloudflare:workers'],
 plugins:[{name:'assets',setup(b){
   b.onResolve({filter:/generated\.mjs$/},()=>({namespace:'ui',path:'ui'}))
   b.onLoad({filter:/.*/,namespace:'ui'},()=>({contents:Object.entries(assets).map(([k,v])=>'export const '+k+'='+JSON.stringify(v)).join(';\n')}))
 }}]})).outputFiles[0]
fs.mkdirSync('build/companion',{recursive:true})
fs.writeFileSync('build/companion/worker.mjs',worker.contents)
