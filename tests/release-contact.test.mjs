import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8')
test('approved feedback and installer contacts are separate fixed destinations',()=>{
  const approved='zeruik@qq.com',work='717418651@qq.com'
  const help=read('src/help.jsx').match(/className="contactRow"[^\n]*/g)
  assert.equal(help?.length,1)
  assert.deepEqual(help[0].match(/[\w.+-]+@[\w.-]+\.[a-z]+/gi),[approved,approved])
  const agreement=read('assets/agreement.txt')
  assert.deepEqual(agreement.match(/[\w.+-]+@[\w.-]+\.[a-z]+/gi),[work])
  assert(read('src/main.mjs').includes("shell.openExternal('mailto:"+approved+"')"))
  const installer=read('tools/desktop.iss')
  assert(installer.includes('LicenseFile=..\\assets\\agreement.txt'))
  assert(installer.includes('Source: "..\\assets\\agreement.txt"; DestDir: "{app}"'))
  assert(read('tests/personal-desktop.mjs').includes("const email='"+approved+"'"))
})
