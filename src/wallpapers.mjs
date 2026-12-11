// Shared by the packager, protocol allowlist, preferences and renderer.
export const illustrated=[
  ['shanshui','青绿山河',44],['window','小橘听雨',23],['glacier','极夜之湖',48],
  ['shore','柠檬海岸',50],['plum','宫墙落雪',40],['orbit','星环之下',83],
  ['sakura','樱花列车',50],['ocean','深海微光',28],['ribbon','琉璃',52],
  ['cedar','静林薄雾',48],['copper','赤砂暮色',51],['nocturne','午夜电光',56],
  ['ceramic','暖釉纸纹',50],['dune','沙丘晨线',52],['inkbay','水墨月湾',50],['firefly','夏夜萤火',49]
]
export const wallpapers=illustrated
export const migratedWall=id=>({ridge:'shanshui',tide:'ocean',aurora:'glacier'})[id]||id
export const wallAssets=new Set(illustrated.flatMap(([id])=>['wall-'+id+'.webp','thumb-'+id+'.webp']))
export const validWall=id=>id==='daily'||id==='off'||id==='private'||wallpapers.some(w=>w[0]===id)
export const privateID=s=>typeof s==='string'&&/^[a-f0-9]{32}$/.test(s)
export const surfaces={cards:80,left:60,right:80,messages:90,user:90,tools:90,editor:95,terminal:95}
export const surfaceLevel=(key,value)=>Number.isInteger(value)&&value>=50&&value<=100?value:surfaces[key]
export const wallLevel=n=>Number.isInteger(n)&&n>=1&&n<=100?n:60
// Glass has its own material controls; they never follow the wallpaper sliders.
export const glassSurfaces={left:52,right:86,cards:86,blur:28}
export const glassLevel=(key,value)=>{
  const limit=key==='blur'?[0,60]:[20,100]
  return Number.isInteger(value)&&value>=limit[0]&&value<=limit[1]?value:glassSurfaces[key]
}
export function currentWall(id,date=new Date()){
  id=migratedWall(id)
  if(id!=='daily')return validWall(id)?id:'off'
  const day=Math.floor(Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/86400000)
  return wallpapers[day%wallpapers.length][0]
}
export function artStyle(id,thumb=false,privateWall){
  if(id==='private'&&privateID(privateWall))return {'--wall-art':'url("local-wall-'+privateWall+'.webp")','--wall-focus':'50%'}
  const entry=illustrated.find(row=>row[0]===id)
  return entry?{'--wall-art':'url("'+(thumb?'thumb':'wall')+'-'+id+'.webp")','--wall-focus':entry[2]+'%'}:{}
}
