import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {execFileSync,spawnSync} from 'node:child_process'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
const tool=fileURLToPath(new URL('../tools/check-desktop-tree.mjs',import.meta.url))
function sandbox(t){
  const cwd=mkdtempSync(join(tmpdir(),'tc-public-rules-'))
  t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  const env={...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null'}
  for(const k of ['GIT_DIR','GIT_INDEX_FILE','GIT_WORK_TREE','GIT_OBJECT_DIRECTORY'])delete env[k]
  const git=(...args)=>execFileSync('git',['-c','user.email=test@example.invalid','-c','user.name=Test',...args],{cwd,env,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
  const review=(...args)=>spawnSync(process.execPath,[tool,...args],{cwd,env,encoding:'utf8'})
  const write=(name,content)=>{writeFileSync(join(cwd,name),content);git('add',name)}
  const save=(message='test')=>git('commit','-qm',message)
  git('init','-q')
  mkdirSync(join(cwd,'docs'))
  write('README.md','base')
  save()
  return {git,write,save,review,base:git('rev-parse','HEAD')}
}
test('release review covers an earlier blob even if absent at HEAD and never echoes sensitive material',t=>{
  const {base,git,write,save,review}=sandbox(t)
  const sample='ghp_'+'a'.repeat(34)
  write('docs/example.md',sample)
  save()
  git('rm','docs/example.md')
  save()
  assert.equal(review().status,0)
  const r=review('--since',base)
  assert.equal(r.status,1)
  assert.match(r.stderr,/content/)
  assert.ok(!(r.stderr+r.stdout).includes(sample))
})
test('release review checks subjects and paths without logging them and refuses an unpinned base',t=>{
  const {base,git,write,save,review}=sandbox(t)
  write('docs/report.md','ok')
  save('ok')
  assert.equal(review('--since',base).status,0)
  assert.notEqual(review('--since','main').status,0)
  write('docs/synthetic-record.key','synthetic')
  save('sk-'+'x'.repeat(36))
  git('rm','docs/synthetic-record.key')
  save()
  const r=review('--since',base)
  assert.equal(r.status,1)
  assert.match(r.stderr,/path/)
  assert.match(r.stderr,/message/)
  assert.doesNotMatch(r.stderr+r.stdout,/synthetic-record|xxxxx/)
})
