import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import {parserAlias} from '../tools/check-parser.mjs'
import {onDemand,ExtensionReview} from '../src/extension-review.mjs'

test('shipped Office skill remains selectable by ID when a local skill has the same name',async()=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'tc-skill-identity-'))
  try{
    const absWorkingDir=fileURLToPath(new URL('..',import.meta.url))
    const pkg=['environment','research','github','documents','extensions'].map(x=>fs.readFileSync(new URL('../assets/builtin/techcode-'+x+'/SKILL.md',import.meta.url),'utf8'))
    const entry=path.join(folder,'loader.mjs')
    await build({absWorkingDir,stdin:{contents:"export {discover,bundledSkills} from './src/extensions.mjs'; export {useSkill,skillIndex} from './src/on-demand.mjs';",resolveDir:absWorkingDir},
      define:{TECHCODE_SKILLS:JSON.stringify(pkg)},alias:parserAlias,bundle:true,platform:'node',format:'esm',
      banner:{js:"import {createRequire} from 'node:module';const require=createRequire(import.meta.url);"},outfile:entry})
    const {discover,bundledSkills,useSkill,skillIndex}=await import(pathToFileURL(entry).href)
    const builtin=bundledSkills(),name='techcode-documents'
    assert.equal(builtin.length,5);assert.equal(new Set(builtin.map(r=>r.id)).size,5)
    const docs=builtin.find(r=>r.name===name)
    const project=path.join(folder,'project'),home=path.join(folder,'home'),shared=path.join(folder,'shared')
    const file=path.join(project,'.techcode','skills','copy','SKILL.md')
    fs.mkdirSync(path.dirname(file),{recursive:true});fs.mkdirSync(home);fs.mkdirSync(shared)
    fs.writeFileSync(file,'---\nname: techcode-documents\ndescription: fixture duplicate\n---\n\nOnly for QA.\n')
    const scan=()=>discover(project,[],home,shared)
    const local=scan().find(r=>r.name===name&&!r.builtin)
    assert(local&&local.id!==docs.id)
    const review=new ExtensionReview()
    for(const provider of ['local','deepseek','openai']){
      const prefs={project,provider,models:{[provider]:'fixture'},autoExtReview:true}
      const c={...prefs,mode:'review',skills:[],signal:new AbortController().signal,discover:scan,
        skillCatalog:()=>builtin,skillOptions:(_c,r)=>({enabled:onDemand(prefs,r),permitted:review.permitted(prefs,r)})}
      const index=skillIndex(c)
      assert(index.includes(docs.id)&&index.includes(name)&&!index.includes(local.id)&&!index.includes(file))
      assert(!index.includes('仅供参考')&&!index.includes('Only for QA.'))
      await assert.rejects(useSkill(c,{name},assert.fail),/Discover/)
      await assert.rejects(useSkill(c,{name:local.id},assert.fail),/审核状态/)
      let activations=0
      const actual=await useSkill(c,{name:docs.id},(_s,_p,auto)=>{assert.equal(auto,true);activations++})
      assert(actual.includes('CreateOffice')&&actual.includes('不能授予操作权限'))
      assert.equal(activations,1)
      assert.equal(c.skills[0].id,docs.id)
      const hidden={...c,skills:[],skillOptions:(_c,r)=>({enabled:onDemand({hiddenBuiltins:[name]},r),permitted:review.permitted(prefs,r)})}
      assert(!skillIndex(hidden).includes(docs.id))
    }
  }finally{fs.rmSync(folder,{recursive:true,force:true})}
})
