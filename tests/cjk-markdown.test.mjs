import test from 'node:test'
import assert from 'node:assert/strict'
import {renderMarkdown} from '../src/markdown.mjs'
test('Chinese bold labels next to Chinese text preserve literal code',()=>{
  const html=renderMarkdown('**重点：**继续。文字**「方案」**有效。\n\n'+String.fromCharCode(96)+'**重点：**继续'+String.fromCharCode(96))
  assert.match(html,/<strong>重点：<\/strong>继续/)
  assert.match(html,/<strong>「方案」<\/strong>有效/)
  assert.match(html,/<code>\*\*重点：\*\*继续<\/code>/)
})
