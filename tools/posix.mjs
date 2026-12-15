import fs from 'node:fs'
import path from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {execFileSync} from 'node:child_process'
import {createPackage} from '@electron/asar'
import {reviewPayload} from './review-payload.mjs'
import {filename} from '../src/update.mjs'
import sharp from 'sharp'
import {desktops,desktopName} from './linux-desktops.mjs'
const run=(cmd,...args)=>execFileSync(cmd,args,{stdio:'inherit'})
const copy=(src,dst)=>{fs.mkdirSync(path.dirname(dst),{recursive:true});fs.copyFileSync(src,dst)}
export async function pack(root,version,entries){
  const mac=process.platform==='darwin',arch=process.arch
  const dist='node_modules/electron/dist',stage='out/native'
  const app=stage+(mac?'/TechCode.app':'/opt/TechCode')
  const res=app+(mac?'/Contents/Resources':'/resources')
  fs.mkdirSync('out',{recursive:true})
  fs.mkdirSync(stage) // refuse stale or mixed release inputs
  if(mac)run('ditto',dist+'/Electron.app',app)
  else fs.cpSync(dist,app,{recursive:true,verbatimSymlinks:true})
  fs.rmSync(res+'/default_app.asar',{force:true})
  await createPackage(root,res+'/app.asar')
  console.log('Packaged content review',reviewPayload(res+'/app.asar',version,entries))
  copy(root+'/NOTICE.txt',res+'/NOTICE.txt')
  const terminal=res+'/terminal',pty='node_modules/node-pty/'
  for(const f of ['index','terminal','types','interfaces','eventEmitter2','utils','unixTerminal'])
    copy(pty+'lib/'+f+'.js',terminal+'/lib/'+f+'.js')
  const dest=terminal+'/build/Release/'
  const source=mac?'prebuilds/darwin-'+arch+'/':'build/Release/'
  copy(pty+source+'pty.node',dest+'pty.node')
  if(!mac){
    const audit=execFileSync('readelf',['-W','-V',dest+'pty.node'],{encoding:'utf8'})
    const versions=[...audit.matchAll(/\bGLIBC_(\d+)\.(\d+)\b/g)]
    if(!versions.length||versions.some(([,major,minor])=>+major>2||+major===2&&+minor>28))
      throw Error('Build the Linux terminal with bash tools/linux-pty.sh before packaging')
  }
  const out='out/'+filename(version)
  if(mac){
    copy(pty+source+'spawn-helper',dest+'spawn-helper')
    fs.chmodSync(dest+'spawn-helper',0o755)
    for(const f of ['LICENSE','LICENSES.chromium.html'])copy(dist+'/'+f,res+'/'+f)
    fs.renameSync(app+'/Contents/MacOS/Electron',app+'/Contents/MacOS/TechCode')
    const plist=app+'/Contents/Info.plist',icons='out/TechCode.iconset'
    fs.mkdirSync(icons)
    for(const n of [16,32,128,256,512])for(const scale of [1,2])
      await sharp(root+'/techcode.png').resize(n*scale).toFile(icons+'/icon_'+n+'x'+n+(scale===2?'@2x':'')+'.png')
    run('iconutil','-c','icns',icons,'-o',res+'/TechCode.icns')
    for(const [k,v] of Object.entries({CFBundleExecutable:'TechCode',CFBundleName:'TechCode',CFBundleDisplayName:'TechCode',CFBundleIdentifier:'app.techcode.desktop',CFBundleVersion:version,CFBundleShortVersionString:version,CFBundleIconFile:'TechCode.icns',NSMicrophoneUsageDescription:'TechCode records audio when you start dictation.'}))
      run('plutil','-replace',k,'-string',v,plist)
    for(const f of [dest+'pty.node',dest+'spawn-helper',app])run('codesign','--force','--deep','--sign','-',f)
    run('codesign','--verify','--deep','--strict',app)
    // Keep the legacy DMG filename. Both first-time installs and in-app updates
    // use the same system Installer package and a deterministic application path.
    const pkgRoot='out/pkg-root',media='out/pkg-media',components='out/components.plist'
    fs.mkdirSync(pkgRoot+'/Applications',{recursive:true})
    fs.mkdirSync(media)
    run('ditto',app,pkgRoot+'/Applications/TechCode.app')
    run('pkgbuild','--analyze','--root',pkgRoot,components)
    run('plutil','-replace','0.BundleIsRelocatable','-bool','NO',components)
    run('pkgbuild','--root',pkgRoot,'--component-plist',components,'--install-location','/',
      '--identifier','app.techcode.desktop.pkg','--version',version,media+'/TechCode.pkg')
    run('hdiutil','create','-volname','TechCode','-srcfolder',media,'-format','UDZO',out)
    // DiskImages may briefly hold the device after create, particularly on hosted runners.
    for(let attempt=0;;attempt++){
      try{
        const output=execFileSync('hdiutil',['verify',out],{encoding:'utf8',env:{...process.env,LC_ALL:'C'},stdio:['ignore','pipe','pipe']})
        process.stdout.write(output)
        break
      }catch(error){
        if(attempt>=4||!/Resource temporarily unavailable|Resource busy/i.test(String(error.stderr)))throw error
        await delay(1000*2**attempt)
      }
    }
  }else{
    fs.renameSync(app+'/electron',app+'/techcode')
    fs.chmodSync(app+'/chrome-sandbox',0o4755)
    fs.mkdirSync(stage+'/DEBIAN')
    fs.writeFileSync(stage+'/DEBIAN/control','Package: techcode\nVersion: '+version+'\nArchitecture: amd64\nSection: devel\nPriority: optional\nMaintainer: TechABJ\nDepends: libgtk-3-0 | libgtk-3-0t64, libnss3, libasound2 | libasound2t64, libxss1, libgbm1, libatk-bridge2.0-0 | libatk-bridge2.0-0t64\nDescription: TechCode desktop AI workspace\n')
    copy(root+'/techcode.png',stage+'/usr/share/icons/hicolor/512x512/apps/techcode.png')
    fs.mkdirSync(stage+'/usr/share/applications')
    fs.writeFileSync(stage+'/usr/share/applications/techcode.desktop','[Desktop Entry]\nName=TechCode\nExec=/opt/TechCode/techcode\nIcon=techcode\nType=Application\nCategories=Development;\nStartupWMClass=TechCode\n')
    const control=stage+'/DEBIAN/control'
    const metadata=fs.readFileSync(control,'utf8').replace('Depends: ','Depends: packagekit-tools, pkexec | policykit-1, libc6 (>= 2.28), libstdc++6, libgcc1 | libgcc-s1, ')
    fs.writeFileSync(control,metadata)
    const buildDeb=file=>run('dpkg-deb','-Zxz','-z3','--root-owner-group','--build',stage,file)
    buildDeb(out)
    for(const desktop of desktops){
      fs.writeFileSync(control,metadata+'X-TechCode-Desktop: '+desktop.id+'\n')
      const doc=stage+'/usr/share/doc/techcode'
      fs.mkdirSync(doc,{recursive:true})
      fs.writeFileSync(doc+'/desktop-target.txt',desktop.name+' x86-64\nhttps://github.com/Zeruik/TechCode/releases\n')
      buildDeb('out/'+desktopName(version,desktop))
    }
  }
}
