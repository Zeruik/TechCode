const $=id=>document.getElementById(id)
const mode=location.pathname
const show=message=>$('status').textContent=message
async function api(path,method='GET',data) {
  const response=await fetch(path,{method,redirect:'error',cache:'no-store',
    headers:{'X-TechCode-Action':'profile','Content-Type':'application/json'},
    body:data?JSON.stringify(data):undefined})
  if(!response.ok)throw Error('操作失败，请检查输入或重新验证邮箱。')
  return response.status===204?null:response.json()
}
function button(id,handler) {
  $(id).onclick=async()=>{
    const buttons=document.querySelectorAll('button')
    buttons.forEach(b=>b.disabled=true)
    try{await handler()}catch{show('操作未完成。请检查网络、输入和登录有效期。')}
    finally{buttons.forEach(b=>b.disabled=false)}
  }
}
if(mode==='/me'||mode==='/admin'){
  $('welcome').hidden=true
  $('signout').hidden=false
  $(mode==='/me'?'member':'manager').hidden=false
}
if(mode==='/me'){
  api('/me/profile').then(({email,saved})=>{
    $('email').textContent=email
    $('remove').hidden=!saved
    if(saved)show('已保存资料。再次保存将替换原记录。')
  }).catch(()=>show('未能读取账号状态，请重新登录。'))
  button('save',async()=>{
    if(!$('consent').checked||!$('nickname').value.trim())return show('请填写昵称并阅读资料保存说明。')
    await api('/me/profile','PUT',{nickname:$('nickname').value,address:$('address').value,consent:'v1'})
    $('remove').hidden=false
    show('资料已加密保存。')
  })
  button('remove',async()=>{
    if(!confirm('删除当前账号保存在资料库中的信息？本机文件与已导出的副本不受影响。'))return
    await api('/me/profile','DELETE')
    $('nickname').value=$('address').value=''
    $('consent').checked=false
    $('remove').hidden=true
    show('已从在线资料库删除。')
  })
}
if(mode==='/admin'){
  button('download',async()=>{
    let after=0
    const records=[]
    do{
      const page=await api('/admin/export?after='+after)
      records.push(...page.records)
      after=page.next
      show('已读取 '+records.length+' 份加密资料')
    }while(after)
    const a=document.createElement('a')
    a.href=URL.createObjectURL(new Blob([JSON.stringify({version:1,records})],{type:'application/json'}))
    a.download='techcode-profiles.json'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),10000)
  })
}
