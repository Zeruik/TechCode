import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {editorAssets,editorPacks,editorPack} from '../src/editor-locales.mjs'

test('editor uses built-in English or a matching offline Monaco message bundle',()=>{
  assert.equal(editorPack('en'),undefined)
  assert.equal(editorPack('zh-CN'),'locale.js')
  assert.equal(editorPack('pt-BR'),'locale-pt-br.js')
  assert.equal(editorPack('../secrets'),undefined)
  assert.equal(editorAssets.size,9)
  const lengths=new Set()
  for(const [language,asset] of editorPacks){
    assert(editorAssets.has(asset))
    assert.equal(editorPack(language),asset)
    const file=new URL('../node_modules/monaco-editor/esm/vs/nls/lang/'+language+'.js',import.meta.url)
    const sandbox={}
    runInNewContext(readFileSync(file,'utf8'),sandbox)
    assert.equal(sandbox._VSCODE_NLS_LANGUAGE,language)
    lengths.add(sandbox._VSCODE_NLS_MESSAGES.length)
  }
  assert.equal(lengths.size,1)
  assert(lengths.values().next().value>500)
  const pt=JSON.parse(readFileSync(new URL('../assets/monaco-pt-br.json',import.meta.url)))
  assert(lengths.has(pt.messages.length))
  assert(pt.messages.every(v=>typeof v==='string'&&v))
  assert.match(pt.messages[1079],/Formatar/)
})
