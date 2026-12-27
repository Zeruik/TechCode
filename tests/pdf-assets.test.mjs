import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BundledPdfData,pdfOptions} from '../src/pdf-assets.js'

test('PDF resources are restricted to a single local file name and its expected category',async()=>{
  const data=new Uint8Array([1,2,3]),options=pdfOptions(data)
  assert.equal(options.data,data)
  assert.equal(options.useWorkerFetch,false)
  assert.equal(options.isEvalSupported,false)
  assert.equal(options.useWasm,false)
  assert.equal(options.BinaryDataFactory,BundledPdfData)
  const loader=new options.BinaryDataFactory()
  for(const [kind,filename] of [
    ['cMapUrl','../UniGB-UCS2-H.bcmap'],['cMapUrl','..\\GB1.bcmap'],
    ['cMapUrl','https://test.invalid/font.bcmap'],['cMapUrl','AB%2fGB.bcmap'],
    ['cMapUrl','font.ttf'],['cMapUrl','test.bcmap?x'],['cMapUrl','toString'],
    ['standardFontDataUrl','something.bcmap'],['standardFontDataUrl','font.ttf\0'],
    ['standardFontDataUrl','file:///font.pfb'],['standardFontDataUrl',{}],
    ['wasmUrl','example.ttf'],['__proto__','X.bcmap']
  ])await assert.rejects(loader.fetch({kind,filename}),/Unsupported local PDF resource/)
})
