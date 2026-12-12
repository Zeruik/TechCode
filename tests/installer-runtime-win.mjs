// Manual, after building the Windows package: node tests/installer-runtime-win.mjs
// Check the PE files selected by the installer. No DLL is loaded and no setup runs.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

function imports(bytes){
  const u16=pos=>bytes.readUInt16LE(pos),u32=pos=>bytes.readUInt32LE(pos)
  const pe=u32(60),optional=pe+24,sections=optional+u16(pe+20)
  assert.equal(u32(pe),0x4550)
  assert.equal(u16(pe+4),0x8664,'Expected an x64 binary')
  assert.equal(u16(optional),0x20b,'Expected a PE32+ optional header')
  function offset(rva){
    for(let i=0;i<u16(pe+6);i++){
      const header=sections+40*i,delta=rva-u32(header+12)
      if(delta>=0&&delta<u32(header+16))return u32(header+20)+delta
    }
    assert.fail('Invalid import RVA')
  }
  function names(index,size,nameField){
    if(index>=u32(optional+108))return []
    const directory=optional+112+index*8,start=u32(directory),length=u32(directory+4)
    if(!start)return []
    const table=offset(start),result=[]
    for(let p=table;p+size<=table+length;p+=size){
      const name=u32(p+nameField)
      if(!name)return result
      if(index===13)assert(u32(p)&1,'Expected RVA-based delay imports')
      const pos=offset(name),end=bytes.indexOf(0,pos)
      assert(end>pos&&end-pos<=255)
      result.push(bytes.toString('ascii',pos,end).toLowerCase())
    }
    assert.fail('Missing import table terminator')
  }
  return {immediate:names(1,20,12),delay:names(13,32,4)}
}

const iss=fs.readFileSync('tools/desktop.iss','utf8')
const files=fs.readFileSync('build/files.iss','utf8')
const entries=[...files.matchAll(/^Source: "\.\.\\out\\TechCode\\([^"]+\.(?:exe|dll|node))";/gmi)]
const binaries=new Map(),externalVC=new Set()
for(const [,rel] of entries){
  const name=path.win32.basename(rel).toLowerCase()
  const info=imports(fs.readFileSync(path.join('out','TechCode',...rel.split('\\'))))
  binaries.set(name,info)
  for(const dll of [...info.immediate,...info.delay])
    if(/^(?:msvcp\d|vcruntime|concrt|vcomp|mfc\d)/.test(dll))externalVC.add(dll)
}
assert(binaries.has('conpty.node')&&binaries.has('conpty_console_list.node'))
assert.deepEqual([...externalVC].filter(dll=>!binaries.has(dll)),[],'Revisit Visual C++ runtime checks for new imports')
const app=binaries.get('techcode.exe')
for(const dll of ['mf.dll','mfplat.dll','mfreadwrite.dll','uiautomationcore.dll']){
  assert(app.delay.includes(dll)&&!app.immediate.includes(dll),dll+' is no longer an optional delay load')
  assert(iss.toLowerCase().includes('{sys}\\'+dll),'Installer lacks '+dll+' probe')
}
const wizard=iss.slice(iss.indexOf('procedure CheckRuntime;'),iss.indexOf('procedure InitializeWizard;'))
for(const name of ['CheckRuntime','RuntimeClick','AddRuntimePage']){
  const body=wizard.split('procedure '+name)[1].split('begin')[1]
  assert.match(body,/^\s*if WizardSilent then Exit;/)
}
assert.doesNotMatch(wizard,/\b(?:Exec|DownloadTemporaryFile|RegWrite\w+)\s*\(/i)
assert.equal((wizard.match(/\bShellExec\(/g)||[]).length,1)
console.log(entries.length+' x64 PE import and delay tables checked. No unbundled VC runtime imports. Silent guards present.')
