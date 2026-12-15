import {readFileSync} from 'node:fs'
import {deflateRawSync} from 'node:zlib'
import {fileURLToPath} from 'node:url'

const source=fileURLToPath(new URL('../src/strings.json',import.meta.url))

// Keep the source table easy to translate. Each bundle can read a single
// column synchronously, without another protocol route or renderer IPC.
export function packLanguages(table){
  const keys=Object.keys(table),width=table[keys[0]].length
  const columns=Array.from({length:width},()=>[])
  for(const key of keys){
    const row=table[key]
    if(row.length!==width||row.some(v=>typeof v!=='string'||!v.trim()))throw Error('Incomplete translation')
    for(let i=0;i<width;i++)columns[i].push(row[i])
  }
  return [keys,...columns].map(values=>deflateRawSync(JSON.stringify(values),{level:9}).toString('base64'))
}

export function languagePlugin(){
  let packed
  return {name:'offline-language-columns',setup(build){
    build.onLoad({filter:/[\\/]strings\.json$/},args=>{
      if(args.path!==source)return
      if(!packed){
        const plain=readFileSync(source,'utf8')
        if(/sk-(?:proj-)?[a-zA-Z0-9_-]{24,}/.test(plain))throw Error('Potential credential in translations')
        packed=JSON.stringify(packLanguages(JSON.parse(plain)))
      }
      return {loader:'json',contents:packed}
    })
  }}
}
