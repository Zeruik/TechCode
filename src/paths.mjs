import fs from 'node:fs'
import path from 'node:path'
export const fileKey=p=>process.platform==='win32'?p.toLowerCase():p
const fileErr='请选择项目内的普通文件或文件夹。'
let dataRoot
export const protectData=folder=>{dataRoot=path.resolve(folder).toLowerCase()}
function inData(file){
  if(!dataRoot)return false
  const p=file.toLowerCase()
  if(p===dataRoot||p.startsWith(dataRoot+path.sep))return true
  // A failed first-run migration can leave a private sibling of Data.
  return p.startsWith(dataRoot+'-')&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(p.slice(dataRoot.length+1).split(path.sep,1)[0])
}
export function safeProject(p){
  if(path.resolve(p).split(path.sep).some(part=>privateFile.test(part)))throw Error('请选择普通工作目录。')
  if(inData(path.resolve(p)))throw Error('TechCode 私有数据不能作为项目。')
}
const privateFile=/^(\.git|\.env(?:\..*)?|\.ssh|\.aws|\.npmrc|credentials(?:\.json)?|\.credentials\.json|id_(?:rsa|ed25519)|.*\.pem|.*\.pfx|.*\.key|vault\.json)$/i

export function inside(root, name, create=false) {
  if(typeof name!=='string'||/[\0-\x1f<>*?|"]|^[/\\]{2}|^[a-z]:[^/\\]/i.test(name))throw Error(fileErr)
  const base=path.resolve(root)
  if(path.relative(base,fs.realpathSync.native(base)))throw Error('项目目录已变更，请重新选择。')
  let resolved=path.resolve(base,name)
  if(inData(resolved)&&!inData(base))throw Error('已阻止访问 TechCode 私有数据。')
  const rel=path.relative(base,resolved)
  if(path.isAbsolute(rel)||rel.split(path.sep).includes('..'))throw Error('无法访问项目外的路径。')
  let cur=base
  for(const part of rel.split(path.sep).filter(Boolean)){
    if(privateFile.test(part)||/[:~]|[ .]$|^(NUL|AUX|PRN|CON|COM\d|LPT\d)(\.|$)/i.test(part))throw Error('已阻止访问敏感文件或特殊路径。')
    cur=path.join(cur,part)
    const st=fs.lstatSync(cur,{throwIfNoEntry:false})
    if(!st){if(create)continue;throw Error('找不到该文件或目录。')}
    if(st.isSymbolicLink()||st.isFile()&&st.nlink>1||(!st.isFile()&&!st.isDirectory()))throw Error(fileErr)
  }
  return resolved
}
export function externalRoot(project,file,create=false){
  if(typeof file!=='string'||!path.isAbsolute(file))return null
  const rel=path.relative(project,file)
  if(!path.isAbsolute(rel)&&!rel.split(path.sep).includes('..'))return null
  const root=path.parse(file).root
  if(root.startsWith('\\\\')||path.resolve(file)===root)throw Error('请选择具体的本机文件夹。')
  safeProject(file)
  inside(root,file,create)
  return root
}
export function toolCheck(root,tool,args,mode){
  if(tool==='Bash'){
    if(mode==='read'||args.run_in_background||!args.command||args.command.length>16000)throw Error('此模式无法执行这条命令。')
    return {ask:true,summary:args.command}
  }
  const search=['Glob','Grep'].includes(tool)
  const ask=['Write','Edit'].includes(tool)
  if(!ask&&!search&&tool!=='Read'||ask&&mode==='read')throw Error('此模式不允许该操作。')
  const full=inside(root,search?(args.path||'.'):args.file_path,tool==='Write')
  const relative=path.relative(root,full)||'.'
  if(!search&&relative==='.')throw Error(fileErr)
  const pat=tool==='Glob'?args.pattern:tool==='Grep'?args.glob:''
  if(pat&&(/[:\0]|\.\.|^[/\\]|[{}!]/.test(pat)||pat.split(/[\\/]/).some(s=>privateFile.test(s))))throw Error('请使用项目内的普通相对路径匹配。')
  return {ask,summary:search?(args.pattern+' · '+relative):relative,full}
}
export function listing(root,folder){
  const full=inside(root,folder)
  const list=fs.readdirSync(full,{withFileTypes:true}).filter(x=>!inData(path.join(full,x.name))&&!privateFile.test(x.name)&&!x.isSymbolicLink())
  list.sort((a,b)=>Number(b.isDirectory())-Number(a.isDirectory())||a.name.localeCompare(b.name,'zh-CN'))
  return {more:list.length>300,items:list.slice(0,300).map(d=>({name:d.name,dir:d.isDirectory(),path:path.relative(root,path.join(full,d.name))}))}
}
export function preview(root,name,limit=240000){
  const full=inside(root,name)
  const stat=fs.statSync(full)
  if(!stat.isFile()||stat.size>limit)throw Error('文件过大或不是普通文件，无法预览。')
  const content=fs.readFileSync(full,'utf8')
  // An uncompressed PDF may be entirely ASCII, even under a different suffix.
  // The text tools lack page boundaries; only the scoped PDF reader may open it.
  if(/\.pdf$/iu.test(full)||/%PDF-\d\.\d(?=\s|$)/u.test(content.slice(0,1024))){
    const error=Error('PDF 不能按原始文本读取或修改，请用 Read 核对已选页码。')
    error.code='PDF_NOT_TEXT'
    throw error
  }
  if(content.includes('\0')||/\ufffd/.test(content))throw Error('预览支持 UTF-8 文本文件。')
  return content
}
