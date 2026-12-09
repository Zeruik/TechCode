import test from 'node:test'
import {build} from 'esbuild'
import assert from 'node:assert/strict'
const {outputFiles}=await build({stdin:{contents:`export {decode} from './src/doc-formats.jsx';export {activateLogic} from './src/logic-runtime.mjs';export {compileLogic} from './src/logic-compile.mjs'`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false,logLevel:'silent'})
const {decode,activateLogic,compileLogic}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'))
const parse=(str,ext='csv')=>decode(ext,new TextEncoder().encode(str),true).sheets[0].get().map(([,row])=>row)
const code=String.raw`return ext === "tsv" ? "\t" : text.includes(",") ? "," : text.includes(";") ? ";" : ",";`
test('CSV delimiters and final record survive activated and reverted policy',()=>{
const rows=[['title','number'],['x;y','12']]
assert.deepEqual(parse('title;number\r\n"x;y";12'),[['title;number'],['x;y;12']])
activateLogic([{id:'table',...compileLogic('table',code)}])
for(const [csv,want,ext] of [
  ['title;number\r\n"x;y";12',rows],
  ['title;number\r\n'+Array(539).fill('"x;y";12').join('\r\n'),[rows[0],...Array.from({length:499},()=>rows[1])]],
  ['"title, more";number\r\n"x;y";12',[['title, more','number'],rows[1]]],
  ['"title\r\ncontinued";number\r\n"x;y";12\r\n',[['title\r\ncontinued','number'],rows[1]]],
  ['"title ""quoted,""";number\r\n"x;y";12',[['title "quoted,"','number'],rows[1]]],
  ['"title;still quoted",number\r\n"x,y",12\r\n',[['title;still quoted','number'],['x,y','12']]],
  ['title\tnumber\r\n"x;y"\t12\r\n',rows,'tsv'],
  ['name,amount\r\nx,12\r\n',[['name','amount'],['x','12']]],
  ['name,amount\r\nx,\r\n',[['name','amount'],['x','']]],
])assert.deepEqual(parse(csv,ext),want)
activateLogic([])
assert.deepEqual(parse('title;number\r\n"x;y";12'),[['title;number'],['x;y;12']])
})
