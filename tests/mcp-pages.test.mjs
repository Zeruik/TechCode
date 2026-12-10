import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {plugins,execute} from '../src/actions.mjs'

test('MCP follows opaque cursors and avoids repeated cursors; page-two execution still requires permission',async t=>{
  const project=fs.mkdtempSync(path.join(os.tmpdir(),'techcode-mcp-pages-'))
  const read=()=>fs.readFileSync(path.join(project,'mcp-pages-audit.log'),'utf8').trim().split('\n')
  const nonce=randomUUID(), opened=[],tools=new Map(), signal=AbortSignal.timeout(8000)
  const service={id:'isolation-check',tag:'fixture'}, mcpServers={fixture:{
    type:'stdio',command:process.execPath,args:[fileURLToPath(new URL('./fixture-mcp-pages.mjs',import.meta.url)),nonce]
  }}
  t.after(async()=>{await Promise.allSettled(opened.map(client=>client.close()));fs.rmSync(project,{recursive:true,force:true})})
  await plugins({services:[service],mcpServers,project,signal},opened,tools)
  assert.deepEqual([...tools.keys()],['mcp__fixture__firstPage','mcp__fixture__secondPage'])
  assert.deepEqual(read(),['one','two'])
  const decl=tools.get('mcp__fixture__secondPage'),call={name:decl.name,input:{}}
  const opts={mode:'review',project,signal,announce:()=>{},auto:()=>assert.fail('must not grant automatically')}
  await assert.rejects(execute({...opts,confirm:async()=>false},call,decl.exec),/用户拒绝/)
  assert.deepEqual(read(),['one','two'])
  assert.equal(await execute({...opts,confirm:async()=>true},call,decl.exec),nonce)
  assert.deepEqual(read(),['one','two','call'])
})
