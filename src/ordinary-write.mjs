// Automatic writes are limited to editable source, prose and data. Lifecycle,
// permission, dependency and editor configuration files require a separate choice.
export function ordinaryWrite(name,{before,after}){
  if(typeof name!=='string'||name.length>320||typeof after!=='string'||!after.trim()||
    Buffer.byteLength(after)>128*1024||before!=null&&(typeof before!=='string'||Buffer.byteLength(before)>128*1024))return false
  const parts=name.split(/[\\/]/),base=parts.at(-1)
  if(!base||parts.some(p=>!p||p.startsWith('.')||/[~:\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(p)))return false
  if(parts.some(p=>/^(?:node_modules|vendor|dist|build|bin|obj|out|scripts?|hooks?|tools?|config(?:s|uration)?|credentials?|secrets?|plugins?|extensions?|workflows?|skills?|prompts?|rules?|agents?|__pycache__)$/i.test(p)))return false
  if(!/\.(?:txt|md|rst|csv|tsv|json|jsonl|js|mjs|cjs|ts|tsx|jsx|html?|css|scss|sass|less|vue|svelte|py|c|h|cpp|cxx|hpp|cc|cs|rs|go|java|kt|swift|dart|scala)$/i.test(base))return false
  if(/^(?:agents?|claude|gemini|skill|instructions?|prompts?|security|codeowners|license|copying|cmakelists|makefile|requirements.*|constraints.*|package(?:-lock)?|manifest(?:\..*)?|deno|tsconfig(?:\..*)?|jsconfig|tasks|settings|launch|extensions|composer|binding|setup|conftest|usercustomize|sitecustomize|build|gulpfile|gruntfile|jenkinsfile|dockerfile|nuget|go\.mod|global|appsettings(?:\..*)?)\./i.test(base)||
     /(?:^|[-. _])(?:config|lock|credentials?|passwords?|auth|tokens?|secrets?|keystores?|private[-_]?key)(?:[. _-]|$)/i.test(base))return false
  const protectedText=/^\s*#!|[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]|-----BEGIN [^\n]*PRIVATE KEY-----|\b(?:api[_-]?key|password|secret[_-]?key|access[_-]?token)["']?\s*[:=]\s*["'][^"'\n]{4,}/im
  if(protectedText.test(after)||before&&protectedText.test(before))return false
  return !(before?.length>512&&after.length<before.length*.35)
}
