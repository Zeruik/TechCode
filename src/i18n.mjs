import strings from './strings.json' with {type:'json'}
import {languageColumn} from './language-column.mjs'
export const languages=[['zh-CN','简体中文'],['en','English'],['ja','日本語'],['ko','한국어'],['de','Deutsch'],['fr','Français'],['es','Español'],['pt-BR','Português (Brasil)'],['ru','Русский'],['it','Italiano']]
let locale='zh-CN',column=-1,dictionary
export const language=()=>locale
export function setLocale(value='zh-CN'){
  if(locale===value||!languages.some(([id])=>id===value))return
  locale=value;column=languages.findIndex(([id])=>id===value)-1;dictionary=undefined
  if(typeof document!=='undefined')document.documentElement.lang=value
}
const system=typeof window!=='undefined'?(/Mac/.test(navigator.platform)?'macOS':/Linux/.test(navigator.platform)?'Linux':'Windows'):process.platform==='win32'?'Windows':process.platform==='darwin'?'macOS':'Linux'
// Exact, offline UI keys only. Keep external values intact.
export function tr(value,context){
  if((column<0&&system==='Windows')||typeof value!=='string')return value
  const key=value.trim()
  if(column>=0&&context==='reasoning'&&key==='关闭')return tr('关闭思考')
  dictionary??=languageColumn(strings,column)
  let v=dictionary.get(key)
  if(v===undefined)return value
  if(system!=='Windows')v=v.replaceAll('Windows',system).replaceAll('PowerShell','Bash').replaceAll('Git Bash','Bash')
  return value.replace(key,()=>v)
}
