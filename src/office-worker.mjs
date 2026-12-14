import {unzipSync} from 'fflate'
import {word} from './legacy-word.mjs'
self.onmessage=({data:{bytes,ext}})=>{
  try{
    if(ext==='doc'){postMessage({legacy:word(bytes)});return}
    let sum=0,n=0
    const data=unzipSync(bytes,{filter:e=>{
      if(!/^(word\/(document\.xml|styles\.xml|_rels\/document.xml.rels|media\/[^/]+\.(png|jpe?g))|xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[\w-]+\.xml)|ppt\/(presentation\.xml|(?:_rels\/)?presentation\.xml\.rels|slides\/[^/\\]+\.xml))$/i.test(e.name))return false
      if(++n>650||e.originalSize>12500000||(sum+=e.originalSize)>44000000)throw Error()
      return true
    }})
    postMessage({data})
  }catch{postMessage({error:true})}
}
