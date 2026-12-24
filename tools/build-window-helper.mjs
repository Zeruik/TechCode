// Windows release builds compile the exact same control source used by the
// developer bridge. The desktop bundle pins the resulting executable digest.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {nativeSource} from '../src/desktop.win.mjs'

const entry=String.raw`
static class SkymouseProgram {
  [STAThread] static int Main(){
    try{
      if(!Console.IsInputRedirected||!Console.IsOutputRedirected)return 2;
      Console.InputEncoding=Console.OutputEncoding=new UTF8Encoding(false);
      WindowLink.Run();
      return 0;
    }catch{return 1;}
  }
}
`
export function buildWindowHelper(dir){
  if(process.platform!=='win32')throw Error('The desktop helper requires a Windows build host.')
  const framework=path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319')
  const csc=path.join(framework,'csc.exe')
  const base=['mscorlib','System','System.Core','System.Drawing','System.Windows.Forms','System.Web.Extensions','Accessibility']
  const wpf=['WindowsBase','UIAutomationClient','UIAutomationTypes']
  const refs=[...base,...wpf.map(name=>path.join('WPF',name))]
  fs.mkdirSync(dir,{recursive:true})
  const filename='Skymouse.exe',file=path.join(dir,filename)
  fs.writeFileSync(path.join(dir,'WindowLink.cs'),'\ufeff'+nativeSource+entry)
  execFileSync(csc,['/nologo','/noconfig','/nostdlib+','/target:exe','/platform:x64','/debug-','/optimize+','/out:'+filename,
    ...refs.map(name=>'/reference:'+path.join(framework,name+'.dll')),'WindowLink.cs'],{cwd:dir,windowsHide:true,stdio:'inherit'})
  const bytes=fs.readFileSync(file)
  for(const name of [path.resolve(dir),process.env.USERPROFILE,'\\Users\\']){
    if(name&&['utf8','utf16le'].some(enc=>bytes.includes(Buffer.from(name,enc))))throw Error('Unexpected local path in desktop helper')
  }
  return {file,sha256:createHash('sha256').update(bytes).digest('hex')}
}
