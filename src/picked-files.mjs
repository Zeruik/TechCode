import fs from 'node:fs/promises'
import path from 'node:path'
import {constants} from 'node:fs'
import {inside,safeProject} from './paths.mjs'

// Only native picker results enter this path. Send project-relative references to models.
export async function importPickedFiles(project,picked,current){
  if(picked.length>16)throw Error('每次最多引用 16 个文件。')
  const result=[],created=[],dirs=[]
  try{
    for(const source of picked){
      if(!current())throw Error('项目已改变，请重新打开。')
      const relative=path.relative(project,source)
      if(!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative)){
        result.push(path.relative(project,inside(project,source)))
        continue
      }
      safeProject(source)
      if(/^[/\\]{2}/.test(source))throw Error('请选择普通工作目录。')
      const checked=inside(path.parse(source).root,source)
      if(!(await fs.stat(checked)).isFile())throw Error('请选择普通文件。')
      const folder=inside(project,'attachments',true)
      await fs.mkdir(folder,{recursive:true})
      const destDir=await fs.mkdtemp(path.join(inside(project,folder),'import-'))
      dirs.push(destDir)
      const dest=inside(project,path.join(destDir,path.basename(source)),true)
      created.push(dest)
      await fs.copyFile(checked,dest,constants.COPYFILE_EXCL)
      result.push(path.relative(project,dest))
    }
    if(!current())throw Error('项目已改变，请重新打开。')
    return result
  }catch(error){
    for(const dest of created)await fs.unlink(dest).catch(()=>{})
    for(const dir of dirs)await fs.rmdir(dir).catch(()=>{})
    throw error
  }
}
