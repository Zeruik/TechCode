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
    const pkg=['environment','research','github','documents','extensions','xiumi-article','text-stats','json-check','web-verify','file-compare'].map(x=>fs.readFileSync(new URL('../assets/builtin/techcode-'+x+'/SKILL.md',import.meta.url),'utf8'))
    const entry=path.join(folder,'loader.mjs')
    await build({absWorkingDir,stdin:{contents:"export {discover,bundledSkills} from './src/extensions.mjs'; export {autoBuiltinSkill,isXiumiLocalDraft,useSkill,skillIndex} from './src/on-demand.mjs';",resolveDir:absWorkingDir},
      define:{TECHCODE_SKILLS:JSON.stringify(pkg)},alias:parserAlias,bundle:true,platform:'node',format:'esm',
      banner:{js:"import {createRequire} from 'node:module';const require=createRequire(import.meta.url);"},outfile:entry})
    const {discover,bundledSkills,autoBuiltinSkill,isXiumiLocalDraft,useSkill,skillIndex}=await import(pathToFileURL(entry).href)
    const builtin=bundledSkills(),name='techcode-documents'
    assert.equal(builtin.length,10);assert.equal(new Set(builtin.map(r=>r.id)).size,10)
    const docs=builtin.find(r=>r.name===name)
    const project=path.join(folder,'project'),home=path.join(folder,'home'),shared=path.join(folder,'shared')
    const file=path.join(project,'.techcode','skills','copy','SKILL.md')
    fs.mkdirSync(path.dirname(file),{recursive:true});fs.mkdirSync(home);fs.mkdirSync(shared)
    fs.writeFileSync(file,'---\nname: techcode-documents\ndescription: fixture duplicate\n---\n\nOnly for QA.\n')
    const scan=()=>discover(project,[],home,shared)
    const local=scan().find(r=>r.name===name&&!r.builtin)
    assert(local&&local.id!==docs.id)
    const review=new ExtensionReview()
    const xiumi=builtin.find(r=>r.name==='techcode-xiumi-article')
    assert(xiumi?.builtin)
    assert(isXiumiLocalDraft('/秀米 写稿'))
    assert(isXiumiLocalDraft('写一篇秀米推文为 demo.md，只做本地文件，不要联网'))
    assert(!isXiumiLocalDraft('在秀米网页导入 demo.md，把草稿排版'))
    assert(isXiumiLocalDraft('写一篇秀米推文'))
    assert(!isXiumiLocalDraft('帮我做个秀米推文，先联网查资料'))
    const prefs={project,provider:'local',models:{local:'fixture'}}
    const c={...prefs,mode:'review',skills:[],skillCatalog:()=>builtin,skillOptions:(_c,r)=>({enabled:onDemand(prefs,r),permitted:review.permitted(prefs,r)})}
    for(const [prompt,name] of [['帮我统计字数','text-stats'],['检查 JSON 语法','json-check'],['比对两份文档','file-compare'],['核对网页来源','web-verify']]){
      const selected=autoBuiltinSkill({...c,prompt})
      assert.equal(selected.skill.name,'techcode-'+name)
      prefs.hiddenBuiltins=[selected.skill.name]
      assert.equal(autoBuiltinSkill({...c,prompt}),null)
      prefs.hiddenBuiltins=[]
      assert.equal(autoBuiltinSkill({...c,prompt:'不要'+prompt}),null)
    }
    for(const [provider,model] of [['local','qwen3.5:4b'],['deepseek','deepseek-chat'],['openai','fixture']]){
      const routed=autoBuiltinSkill({...c,provider,model,prompt:'/秀米 写一个周末推文'})
      assert.equal(routed.skill.id,xiumi.id)
      assert.match(routed.skill.body,/导入 Word\/Excel\/Markdown/)
      assert.match(routed.skill.body,/不自动发布/)
      assert.equal(autoBuiltinSkill({...c,provider,model,prompt:'请做一篇秀米公众号推文'}).skill.id,xiumi.id)
    }
    for(const n of [{prompt:'秀米官网是哪个？'},{prompt:'写一个周末推文'},{prompt:'/秀米 写稿',timer:true},{prompt:'/秀米 写稿',worker:true},{prompt:'/秀米 写稿',mode:'read'},{prompt:'/秀米 写稿',plan:true},
      {prompt:'/秀米 写稿',skillOptions:()=>({enabled:false,permitted:true})},{prompt:'/秀米 写稿',skillOptions:()=>({enabled:true,permitted:false})}]){
      assert.equal(autoBuiltinSkill({...c,...n}),null)
    }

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
