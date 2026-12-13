import {build} from 'esbuild'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
const cwd=fileURLToPath(new URL('.',import.meta.url))
const read=name=>readFileSync(cwd+name,'utf8')
const out=cwd+'../../build/accounts/'
mkdirSync(out,{recursive:true})
const license=['TweetNaCl.js',read('../node_modules/tweetnacl/LICENSE'),'jose',read('../node_modules/jose/LICENSE.md')].join('\n')
const assets={'/notice':[license,'text/plain; charset=utf-8'],'/':[read('portal.html'),'text/html; charset=utf-8'],'/account.css':[read('account.css'),'text/css'],'/account.js':[read('account.js'),'text/javascript']}
const common={absWorkingDir:cwd,bundle:true,write:false,minify:true}
const worker=await build({...common,entryPoints:['worker.mjs'],format:'esm',external:['cloudflare:workers'],
  plugins:[{name:'assets',setup(b){
    b.onResolve({filter:/generated\.mjs$/},()=>({namespace:'ui',path:'ui'}))
    b.onLoad({filter:/.*/,namespace:'ui'},()=>({contents:'export default '+JSON.stringify(assets)}))
  }}]})
writeFileSync(out+'worker.mjs',worker.outputFiles[0].contents)
const script=(await build({...common,entryPoints:['vault.js']})).outputFiles[0].text
const hash=createHash('sha256').update(script).digest('base64')
writeFileSync(out+'offline.html',`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<title>TechCode · 离线管理台</title>
<style>${read('account.css')}main{width:min(100%,920px)}td,th{text-align:left;padding:10px;border-bottom:1px solid #fff2}table{width:100%;table-layout:fixed}</style>
<main><small>TECHCODE / LOCAL</small><h1>离线管理台</h1><p>仅在本机打开。密钥和解密结果不会发送到服务器。</p>
<label>邮箱验证后导出的加密资料<input type="file" id="data" accept=".json"></label>
<label>管理员本机密钥<input type="file" id="key" accept=".techcode-owner"></label>
<button id="unlock" class="primary">解锁查看</button><button id="close">立即锁定</button>
<p id="count" role="status">资料已锁定</p><table><thead><tr><th>昵称</th><th>邮箱</th><th>称呼</th><th>确认时间</th></tr></thead><tbody id="rows"></tbody></table></main>
<script>${script}</script></html>`)
writeFileSync(out+'LICENSE.txt',license)
