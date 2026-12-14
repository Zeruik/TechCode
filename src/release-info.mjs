// Versioned separately from update availability. This copy is shipped offline
// with the app and is checked against the desktop package during every build.
export const highlightsVersion='2.10.1'
export function needsHighlights(seen,installed=highlightsVersion){
  if(installed!==highlightsVersion)return false
  if(typeof seen!=='string'||!/^\d+\.\d+\.\d+$/.test(seen))return true
  const prior=seen.split('.').map(Number)
  const diff=installed.split('.').map((n,i)=>Number(n)-prior[i]).find(n=>n!==0)
  return diff>0
}
