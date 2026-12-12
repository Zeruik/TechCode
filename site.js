const q=s=>document.querySelector(s)
const icons=id=>'<svg><use href="#'+id+'"/></svg>'
const panel=q('#panel'),tabs=[...document.querySelectorAll('.tabs button')]
const demo=(prompt,text,body)=>'<div class="bubble">'+prompt+'</div><div class="bot"><img src="media/red.webp" alt="">小红 <small>主 Agent</small></div><p>'+text+'</p>'+body
const content=[panel.innerHTML,
demo('把观测数据按日期排序','先复制一份数组，保留原始记录的顺序。','<pre class="snippet"><b>const</b> sorted = [...records]\n  .sort((a, b) =&gt;\n    Date.parse(a.time) -\n    Date.parse(b.time)\n  )</pre><div class="output">'+icons('code')+' observations.ts <span>+ 5 行</span></div>'),
demo('提取第 3 页的关键结论','整理了观测条件和结论，保留原文页码。','<div class="sheet"><b>星环观测纪要</b><p>日落后，星环的明暗分界逐渐清晰。下一次观测将使用相同机位，对照不同曝光下的细节。</p><small>观测日志　/　第 3 页</small></div><div class="output">'+icons('file')+' 观测纪要.docx <span>待核对</span></div>')]
tabs.forEach((btn,i)=>btn.onclick=()=>{tabs.forEach(t=>t.setAttribute('aria-pressed',String(t===btn)));panel.classList.remove('switch');panel.innerHTML=content[i];void panel.offsetWidth;panel.classList.add('switch')})
for(let i=0;i<64;i++){
 const star=document.createElement('i')
 star.style.cssText='top:'+Math.random()*58+'%;left:'+Math.random()*100+'%;animation-delay:-'+Math.random()*9+'s'
 q('.stars').append(star)
}
q('#zoom').onclick=()=>q('dialog').showModal()
q('dialog').onclick=()=>q('dialog').close()
const systems=[['Windows','x64','x64-Setup.exe'],['macOS','Apple 芯片','macOS-arm64.dmg'],['macOS','Intel','macOS-x64.dmg'],['Linux','x64','linux-x64.deb'],['统信 UOS','桌面版 x64','UOS-desktop-x64.deb'],['银河麒麟','桌面版 x64','Kylin-desktop-x64.deb']]
const v=q('.ver').textContent.slice(1)
for(const [os,arch,file] of systems){
 const a=document.createElement('a')
 a.href='https://github.com/Zeruik/TechCode/releases/download/v'+v+'/TechCode-'+v+'-'+file
 a.className='package'
 a.innerHTML='<div><b>'+os+'</b><small>'+arch+'　·　.'+file.split('.').at(-1)+'</small></div>'+icons('down')
 q('#packages').append(a)
}

// The installation guide adapts locally. Pairing happens only on the user's relay.
const picker=q('.platform-picker')
const platforms=[...picker.querySelectorAll('button')]
function showPlatform(button){
  for(const item of platforms){
    item.setAttribute('aria-pressed',String(item===button))
    document.getElementById(item.getAttribute('aria-controls')).hidden=item!==button
  }
}
for(const button of platforms)button.onclick=()=>showPlatform(button)
showPlatform(platforms[/Android/i.test(navigator.userAgent)?1:0])
picker.hidden=false

// This preview is local UI only. It has no connection to the companion protocol.
const choices=q('.approval'),decision=q('.decision')
choices.hidden=false
for(const button of choices.querySelectorAll('button')){
  button.onclick=()=>{
    const approved=button.dataset.decision==='allow'
    choices.hidden=true
    decision.textContent=approved?'演示已允许本次修改':'演示已保留原文'
    const replay=document.createElement('button')
    replay.type='button'
    replay.textContent='重播演示'
    replay.onclick=()=>{
      decision.replaceChildren()
      choices.hidden=false
      button.focus({preventScroll:true})
    }
    decision.append(replay)
    replay.focus({preventScroll:true})
  }
}
