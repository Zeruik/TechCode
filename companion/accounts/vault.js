import {owner,open} from './box.mjs'
const $=id=>document.getElementById(id)
function clear(){
  $('rows').replaceChildren()
  $('count').textContent='资料已锁定'
  $('key').value=''
  $('data').value=''
}
$('close').onclick=clear
window.addEventListener('pagehide',clear)
let timer
$('unlock').onclick=async()=>{
  let pair
  try{
    if(location.protocol!=='file:')throw Error()
    const key=$('key').files[0],data=$('data').files[0]
    if(key.size>128||data.size>32*1024*1024)throw Error()
    pair=owner((await key.text()).trim())
    const pack=JSON.parse(await data.text())
    if(pack.version!==1||!Array.isArray(pack.records))throw Error()
    const rows=document.createDocumentFragment()
    for(const entry of pack.records){
      const row=document.createElement('tr')
      const user=open(entry,pair.secretKey)
      for(const text of [user.nickname,user.email,user.address,user.at]){
        const cell=document.createElement('td')
        cell.textContent=text
        row.append(cell)
      }
      rows.append(row)
    }
    clear()
    $('rows').append(rows)
    $('count').textContent=pack.records.length+' 位用户 · 3 分钟后自动锁定'
    clearTimeout(timer)
    timer=setTimeout(clear,180000)
  }catch{clear();$('count').textContent='无法解锁，请检查资料与本机密钥。'}
  finally{pair?.secretKey.fill(0)}
}
