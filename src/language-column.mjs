import {inflateSync,strFromU8} from 'fflate'

function values(s){
  const bytes=Uint8Array.from(atob(s),c=>c.charCodeAt(0))
  return JSON.parse(strFromU8(inflateSync(bytes)))
}

// Development uses the source table. A packaged app stores one compressed
// column per language, with Chinese keys in the first column.
export function languageColumn(table,column){
  const data=new Map()
  if(!Array.isArray(table)){
    for(const [key,row] of Object.entries(table))data.set(key,column<0?key:row[column]||row[0])
    return data
  }
  const keys=values(table[0])
  const localized=column<0?keys:values(table[column+1])
  if(localized.length!==keys.length)throw Error('Invalid language column')
  for(let i=0;i<keys.length;i++)data.set(keys[i],localized[i])
  return data
}
