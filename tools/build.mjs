import {highlightsVersion} from '../src/release-info.mjs'
import {localizePlugin} from './localize.mjs'
import {languagePlugin} from './language-pack.mjs'
import * as esbuild from 'esbuild'
import * as fs from 'node:fs'
import path from 'node:path'
import {createPackage,extractFile} from '@electron/asar'
import {reviewPayload} from './review-payload.mjs'
import {NtExecutable,NtExecutableResource} from 'pe-library'
import {Data,Resource} from 'resedit'
import {checkParser,parserAlias} from './check-parser.mjs'
import {illustrated,wallAssets} from '../src/wallpapers.mjs'
import sharp from 'sharp'
import {editorPacks,editorAssets} from '../src/editor-locales.mjs'

const meta=JSON.parse(fs.readFileSync('package.json'))
const {name,productName,version}=meta
if(version!==highlightsVersion)throw Error('Update the in-app release highlights before building this version.')
const root='build/app'
fs.mkdirSync(root,{recursive:true})
fs.writeFileSync(root+'/package.json',JSON.stringify({name,productName,version,main:'main.mjs',type:'module'}))
const localTools=['pdf-assets.js','studio-task.html','studio-task-preload.cjs','local-tools.html','local-tools.css','local-tools.js','local-tools-preload.cjs']
for(const f of [...localTools,'index.html','preload.cjs','pdf-task.html','pdf-task-preload.cjs','pdf-task.js'])fs.copyFileSync('src/'+f,root+'/'+f)
await (await import('sharp')).default('assets/xiaohong.webp').resize(512,512,{fit:'contain',background:'#00000000'}).png().toFile(root+'/techcode.png')
for(const [id] of illustrated){
  const src='wall-'+id+'.webp'
  fs.copyFileSync('assets/'+src,root+'/'+src)
  await sharp('assets/'+src).resize(360).webp({quality:77}).toFile(root+'/thumb-'+id+'.webp')
}
const art=['techcode.ico','xiaohong.webp','xiaoju.webp','xiaoju-sleep.webp','xiaoju-work.webp',...Array.from({length:16},(_,i)=>'agent-'+(i+1)+'.webp')]
for(const f of art)fs.copyFileSync('assets/'+f,root+'/'+f)
for(const id of ['pet','quick'])fs.writeFileSync(root+'/'+id+'.html',fs.readFileSync('src/companion.html','utf8').replaceAll('ROLE',id))
for(const [k,f] of Object.entries({local:'ollama',openai:'openai',deepseek:'deepseek-color'}))
  fs.copyFileSync('node_modules/@lobehub/icons-static-svg/icons/'+f+'.svg',root+'/'+k+'.svg')
const common={plugins:[localizePlugin,languagePlugin()],bundle:true,metafile:true,logLevel:'info',legalComments:'eof',charset:'utf8'}
const vs='node_modules/monaco-editor/esm/vs/'
for(const [id,file] of editorPacks)fs.copyFileSync(vs+'nls/lang/'+id+'.js',root+'/'+file)
// Monaco 0.58.0 ships an empty pt-BR table. Use VS Code's MIT translations
// (matched by module and localized message) plus 52 translations for newer keys.
const pt=JSON.parse(fs.readFileSync('assets/monaco-pt-br.json','utf8'))
if(JSON.parse(fs.readFileSync('node_modules/monaco-editor/package.json')).version!==pt.version)throw Error('Review Monaco pt-BR message IDs before upgrading')
fs.appendFileSync(root+'/'+editorPacks.get('pt-br'),'\nglobalThis._VSCODE_NLS_MESSAGES='+JSON.stringify(pt.messages)+';\n')
for(const [k,v] of [['pdf','pdf'],['worker-pdf','pdf.worker']])fs.copyFileSync('node_modules/pdfjs-dist/build/'+v+'.min.mjs',root+'/'+k+'.js')
// Preserve the offline PDF reader's network policy. Neither file names
// from a document nor arbitrary node_modules paths are served by Electron.
const pdfData=['pdf-cmaps.js','pdf-basefonts.js']
for(const [dir,pattern,file] of [
  ['cmaps',/^[A-Za-z0-9_-]+\.bcmap$/,pdfData[0]],
  ['standard_fonts',/^[A-Za-z0-9_-]+\.(?:ttf|pfb)$/,pdfData[1]]
]){
  const source=path.join('node_modules/pdfjs-dist',dir)
  const names=fs.readdirSync(source).filter(name=>pattern.test(name)).sort()
  if(!names.length)throw Error('Missing local PDF resources: '+dir)
  const entries=names.map(name=>[name,fs.readFileSync(path.join(source,name)).toString('base64')])
  fs.writeFileSync(path.join(root,file),'export default '+JSON.stringify(Object.fromEntries(entries))+'\n')
}

const workers={'studio-task':'src/studio-task.mjs','worker-voice':'src/voice-input.mjs','worker-clip':'src/video-worker.mjs','worker-office':'src/office-worker.mjs','worker-editor':vs+'editor/editor.worker.js',...Object.fromEntries(['ts','json','css','html'].map(k=>['worker-'+k,vs+'languages/features/'+(k==='ts'?'typescript':k)+'/'+k+'.worker.js']))}
const skillDocs=["techcode-environment","techcode-research","techcode-github","techcode-documents","techcode-extensions","techcode-xiumi-article","techcode-text-stats","techcode-json-check","techcode-web-verify","techcode-file-compare"].map(id=>fs.readFileSync('assets/builtin/'+id+'/SKILL.md','utf8'))
const guide=fs.readFileSync('assets/builtin/techcode-plain-language/SKILL.md','utf8')
const expression=['ZH','EN'].map(tag=>{
  const lines=guide.split(/\r?\n/).filter(s=>s.startsWith(tag+' '))
  if(lines.length!==1||lines[0].length<16||lines[0].length>180)throw Error('Invalid expression guide '+tag)
  return lines[0].slice(3)
})
const helper=process.platform==='win32'&&process.argv.includes('--package')?
  (await import('./build-window-helper.mjs')).buildWindowHelper('build/windows'):null
const results=await Promise.all([
  esbuild.build({...common,entryPoints:['src/desktop-entry.mjs'],define:{TECHCODE_SKYMOUSE:JSON.stringify(helper?.sha256||''),TECHCODE_EXPRESSION:JSON.stringify(expression),TECHCODE_SKILLS:JSON.stringify(skillDocs)},alias:parserAlias,write:false,outfile:root+'/main.mjs',format:'esm',target:'node22',platform:'node',external:['electron'],
    banner:{js:"import {createRequire as _cr} from 'node:module';const require=_cr(import.meta.url);"}}),
  esbuild.build({...common,entryPoints:{ui:'src/app.jsx',quick:'src/quick.jsx',pet:'src/pet.jsx',monaco:'src/monaco.mjs',...workers},outdir:root,loader:{'.ttf':'dataurl'},jsx:'automatic',target:'chrome135',minify:true,
    define:{'process.env.NODE_ENV':'"production"'}}),
  esbuild.build({...common,entryPoints:['src/phone-office-worker.mjs'],outfile:root+'/phone-office-worker.mjs',
    format:'esm',target:'node22',platform:'node'})
])
checkParser(results[0])
fs.writeFileSync(root+'/main.mjs',results[0].outputFiles[0].contents)
const used=new Set(['node_modules/@lobehub/icons-static-svg','node_modules/node-pty','node_modules/@vscode/codicons','node_modules/monaco-editor','node_modules/pdfjs-dist'])
for(const r of results) for(const file of Object.keys(r.metafile.inputs)){
  const dir=file.match(/^(.?[^:]*node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1]
  if(dir)used.add(dir)
}
let legal='TechCode © 2026 TechABJ (@Zeruik). Third-party components retain their own licenses.\nVS Code Codicons by Microsoft, unmodified. https://github.com/microsoft/vscode-codicons | CC BY 4.0 https://creativecommons.org/licenses/by/4.0/\n'
legal+='\nTechCode desktop core: MPL-2.0. Corresponding source and license scope:\nhttps://github.com/Zeruik/TechCode/tree/v'+version+'\n'
legal+='\nMediabunny '+meta.devDependencies.mediabunny+' (MPL-2.0), unmodified source including src/ is available at:\nhttps://registry.npmjs.org/mediabunny/-/mediabunny-'+meta.devDependencies.mediabunny+'.tgz\n'
legal+=fs.readFileSync('LICENSE.scope.md','utf8')+'\n'+fs.readFileSync('LICENSE','utf8')+'\n'
for(const name of ['cmaps/LICENSE','standard_fonts/LICENSE_FOXIT','standard_fonts/LICENSE_LIBERATION']){
  legal+='\npdfjs-dist/'+name+'\n'+fs.readFileSync('node_modules/pdfjs-dist/'+name,'utf8')+'\n'
}
for(const dir of used){
  if(!fs.existsSync(dir))continue
  const files=fs.readdirSync(dir).filter(k=>/^(LICENSE|LICENSE-CODE|LICENCE|COPYING|NOTICE|ThirdPartyNotices)(\..*)?$/i.test(k))
  legal+=dir.split('node_modules/').pop()+'\n'
  for(const file of files)legal+=fs.readFileSync(path.join(dir,file),'utf8')+'\n'
}
if(fs.existsSync('assets/lobehub-license.txt'))legal+=fs.readFileSync('assets/lobehub-license.txt','utf8')
legal+='\nBrazilian Portuguese editor strings adapted from https://github.com/microsoft/vscode-loc\n'+fs.readFileSync('assets/vscode-loc-license.txt','utf8')
fs.writeFileSync(root+'/NOTICE.txt',legal)
if(process.argv.includes('--package')){
  const allowed=[...localTools,...pdfData,...wallAssets,'techcode.png','NOTICE.txt','index.html','main.mjs','phone-office-worker.mjs',...art,'package.json','preload.cjs','ui.js','ui.css','openai.svg','deepseek.svg','local.svg',
    'pet.html','quick.html','pet.js','quick.js','pet.css','quick.css','pdf.js','worker-pdf.js','pdf-task.html','pdf-task-preload.cjs','pdf-task.js','monaco.js','monaco.css',...editorAssets,...Object.keys(workers).map(x=>x+'.js')]
  const entries=fs.readdirSync(root)
  for(const f of entries){
    if(!allowed.includes(f))throw Error('Unexpected packaged file')
    if(/sk-(?:proj-)?[a-zA-Z0-9_-]{24,}/.test(fs.readFileSync(path.join(root,f),'utf8')))throw Error('Potential credential in build')
  }
  if(process.platform!=='win32'){
    await (await import('./posix.mjs')).pack(root,version,entries)
    process.exit(0)
  }
  const out='out/'+productName
  fs.mkdirSync(out,{recursive:true})
  fs.cpSync('node_modules/electron/dist',out,{recursive:true,filter:f=>!f.endsWith('default_app.asar')&&!f.endsWith('electron.exe')&&(!/[\\/]locales[\\/]/.test(f)||/(zh-CN|en-US)\.pak$/.test(f))})
  fs.copyFileSync(helper.file,path.join(out,'resources','Skymouse.exe'))
  const archive=path.join(out,'resources','app.asar')
  await createPackage(root,archive)
  console.log('Packaged content review',reviewPayload(archive,version,entries))
  if(!extractFile(archive,'main.mjs').equals(results[0].outputFiles[0].contents))throw Error('主程序与已校验的构建不一致。')
  if(Object.keys(results[0].metafile.inputs).some(p=>p.includes('@anthropic-ai/')))throw Error('Unapproved runtime bundled')
  fs.copyFileSync(root+'/NOTICE.txt',out+'/NOTICE.txt')
  const exe=NtExecutable.from(fs.readFileSync('node_modules/electron/dist/electron.exe'))
  const res=NtExecutableResource.from(exe)
  fs.copyFileSync('assets/techcode.ico',out+'/techcode.ico')
  const icon=Data.IconFile.from(fs.readFileSync('assets/techcode.ico')).icons.map(i=>i.data)
  for(const group of Resource.IconGroupEntry.fromEntries(res.entries))Resource.IconGroupEntry.replaceIconsForResource(res.entries,group.id,group.lang,icon)
  const ver=Resource.VersionInfo.fromEntries(res.entries)[0]
  for(const lang of ver.getAllLanguagesForStringValues()){
    ver.setStringValues(lang,{FileDescription:productName,ProductName:productName,OriginalFilename:productName+'.exe',CompanyName:'TechABJ',LegalCopyright:'Copyright © 2026 TechABJ (@Zeruik) and third-party authors',InternalName:productName})
  }
  ver.setFileVersion(version);ver.setProductVersion(version)
  ver.outputToResourceEntries(res.entries)
  res.outputResource(exe)
  fs.writeFileSync(out+'/'+productName+'.exe',Buffer.from(exe.generate()))
  // Give the installer explicit filenames. A stray vault, project, log or
  // test profile in the output directory must not become part of a release.
  const shipped=[productName+'.exe','techcode.ico','NOTICE.txt','LICENSE','LICENSES.chromium.html',
    'version','chrome_100_percent.pak','chrome_200_percent.pak','resources.pak','icudtl.dat',
    'snapshot_blob.bin','v8_context_snapshot.bin','vk_swiftshader_icd.json',
    'd3dcompiler_47.dll','dxcompiler.dll','electron_wer.dll','ffmpeg.dll','vk_swiftshader.dll','vulkan-1.dll',
    'locales/en-US.pak','locales/zh-CN.pak','resources/app.asar','resources/Skymouse.exe']
  for(const f of [...'index terminal types interfaces eventEmitter2 shared/conout utils windowsTerminal windowsPtyAgent windowsConoutConnection worker/conoutSocketWorker conpty_console_list_agent'.split(' ').map(s=>'lib/'+s+'.js'),'prebuilds/win32-x64/conpty.node','prebuilds/win32-x64/conpty_console_list.node']){
    const rel='resources/terminal/'+f
    fs.mkdirSync(path.dirname(out+'/'+rel),{recursive:true})
    fs.copyFileSync('node_modules/node-pty/'+f,out+'/'+rel)
    shipped.push(rel)
  }
  const lines=shipped.map(f=>{
    if(!fs.lstatSync(path.join(out,f)).isFile())throw Error('Invalid distribution file')
    const dir=path.posix.dirname(f)
    return ('Source: "../'+out+'/'+f+'"; DestDir: "{app}'+(dir==='.'?'':'/'+dir)+'"; Flags: ignoreversion').replaceAll('/','\\')
  })
  fs.writeFileSync('build/files.iss',lines.join('\n')+'\n')
  // Compute hashes at installer compile time, after any binary signing.
  fs.writeFileSync('build/rollback.iss',shipped.map(f=>{
    const rel=f.replaceAll('/','\\')
    return '  if not SaveProgramFile(\''+rel+'\', \'{#GetSHA256OfFile("..\\out\\TechCode\\'+rel+'")}\') then Exit;'
  }).join('\n')+'\n')
  console.log('Packaged',out)
}
