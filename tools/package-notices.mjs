import fs from 'node:fs'
import path from 'node:path'

// A linked dependency can appear both in the explicit list and in esbuild's
// resolved inputs. Keep distinct copies (including nested versions) and aliases.
export function packageNotices(dirs){
  const seen=new Set()
  let text=''
  for(const dir of dirs){
    if(!fs.existsSync(dir))continue
    const name=dir.replaceAll('\\','/').match(/(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)$/)?.[1]
    if(!name)throw Error('Expected a package directory for third-party notices')
    const key=name+'\0'+fs.realpathSync.native(dir)
    if(seen.has(key))continue
    seen.add(key)
    const files=fs.readdirSync(dir).filter(k=>/^(LICENSE|LICENSE-CODE|LICENCE|COPYING|NOTICE|ThirdPartyNotices)(\..*)?$/i.test(k))
    text+=name+'\n'
    for(const file of files)text+=fs.readFileSync(path.join(dir,file),'utf8')+'\n'
  }
  return text
}
