// Monaco bundles its English labels. Other languages must load before monaco.js.
export const editorPacks=new Map([
  ['zh-cn','locale.js'],...['ja','ko','fr','es','de','ru','it','pt-br'].map(id=>[id,'locale-'+id+'.js'])
])
export const editorAssets=new Set(editorPacks.values())
export function editorPack(language='zh-CN'){
  return editorPacks.get(language.toLowerCase())
}
