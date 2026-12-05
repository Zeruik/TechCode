import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
import {checkParser,parserAlias} from '../tools/check-parser.mjs'

async function compile(alias){
  return build({stdin:{contents:"export {parse} from 'jsonc-parser'",resolveDir:process.cwd()},
    alias,bundle:true,write:false,metafile:true,platform:'node',format:'esm'})
}
test('reject incomplete UMD parser bundle before releasing it',async()=>{
  const broken=await compile({'jsonc-parser':'jsonc-parser/lib/umd/main.js'})
  assert.match(broken.outputFiles[0].text,/\.\/impl\/format/)
  assert.throws(()=>checkParser(broken),/jsonc-parser/)
})
test('parse a plugin config from a standalone bundle with no dependencies on disk',async()=>{
  const good=await compile(parserAlias)
  checkParser(good)
  const {parse}=await import('data:text/javascript;base64,'+Buffer.from(good.outputFiles[0].contents).toString('base64'))
  const errors=[]
  assert.deepEqual(parse('{//可选插件\n "名称":"测试",}',errors,{allowTrailingComma:true}),{名称:'测试'})
  assert.deepEqual(errors,[])
})
