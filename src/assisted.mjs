// Local, fail-closed policy. No classifier calls and no shell allowlist.
export function assistNote(tool,name,{before,after,replaceAll}){
  if(!['Write','Edit'].includes(tool)||typeof name!=='string'||!/\.(md|txt)$/i.test(name))return false
  const parts=name.split(/[\\/]/)
  if(parts.some(p=>!p||p.startsWith('.')||/[~:\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(p)||
      /^(node_modules|vendor|prompts?|instructions?|skills?|agents?|rules?|hooks?)$/i.test(p)))return false
  if(/^(agents?|claude|skill|gemini|system|instructions?|prompts?|requirements.*|constraints.*|cmakelists|license.*|copying|security|codeowners|manifest|robots)\.(txt|md)$/i.test(parts.at(-1)))return false
  if(replaceAll||typeof after!=='string'||!after.trim()||after.length>8192||
     /[\x00-\x08\x0b-\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]|<[!a-z/?]|:\/\/|!\[|\]\s*\(|^\s*(?:#!|---|\+\+\+|~~~|\x60\x60\x60)/im.test(after))return false
  if(before===null)return tool==='Write'
  if(tool!=='Edit'||typeof before!=='string'||!before||before.length>8192)return false
  let i=0,end=before.length,j=after.length
  while(i<end&&before[i]===after[i])i++
  while(i<end&&i<j&&before[end-1]===after[j-1]){end--;j--}
  return end-i<=Math.min(120,before.length*.2)&&j-i<=400
}
