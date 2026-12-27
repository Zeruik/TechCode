// Lay out short notes without asking a model to reproduce names, times or
// amounts. Only split at source boundaries. Never expand a reference, execute
// embedded instructions or silently discard a sentence to fit a page count.
const unsafe=/[\p{Cc}\u202a-\u202e\u2066-\u2069\ufffe\uffff]/u
const numbered=/^(?:\d{1,2}[.、）)]\s*|[一二三四五六七八九十]+、|[-•*]\s+)(?!\d)/u
const punctuation=/[。！；？!?]$/u
const prefix=/^([^:：，,。！？；!?]{1,28})[：:]\s*(.+)$/u
const bare=/^(?!.*(?:https?:|[。？！!?；，,]))[^\d\s].{1,25}$/iu

function sentences(line){
  // Leave decimals, timestamps, units and punctuation inside quotes alone.
  const result=[]
  let from=0,close=''
  const pairs={'「':'」','“':'”','‘':'’','《':'》','（':'）','(':')'}
  for(const [i,ch] of line.split('').entries()){
    if(close){
      if(ch===close.at(-1))close=close.slice(0,-1)
      else if(Object.hasOwn(pairs,ch))close+=pairs[ch]
      continue
    }
    if(Object.hasOwn(pairs,ch))close=pairs[ch]
    if(!punctuation.test(ch)||punctuation.test(line[i+1]||''))continue
    result.push(line.slice(from,i+1).trim())
    from=i+1
  }
  if(line.slice(from).trim())result.push(line.slice(from).trim())
  return result
}
const fitting=(rows,video)=>rows.length>0&&rows.length<=(video?2:5)&&rows.every(s=>s.length<=(video?34:88))

function outline(rows,video){
  const slides=[]
  let current
  for(const row of rows){
    const text=row.replace(numbered,'').trim(),match=prefix.exec(text)
    if(match&&!/(?:\d|https?|ftp)$/iu.test(match[1])&&!match[2].startsWith('//')){
      current={title:match[1].trim(),bullets:sentences(match[2])}
      slides.push(current)
    }else if(current)current.bullets.push(...sentences(text))
    else return
  }
  if(slides.length>1&&slides.every(s=>s.title&&fitting(s.bullets,video)))return slides
}

// Use a sentence's actual lead as the heading. If there is no natural
// boundary a full sentence can be the heading only when body text remains.
function heading(first,more){
  const match=/^([^，。！？,；;：:]{2,22})[，,：:]\s*(.+)$/u.exec(first)
  if(match&&!/[\d时分]$/u.test(match[1])&&!/^(?:https?|ftp)$/iu.test(match[1])&&
    !/^(?:因为|如果|虽然|由于|只要|为了|当|随着|除非|如果说|尽管|即使)/u.test(match[1])&&
    !/[“「《（(]/u.test(match[1]))return [match[1],match[2]]
  if(more&&first.length<=26)return [first,'']
}

export function arrangeMaterial(body,wanted,video){
  const rows=body.map(l=>l.trim()).filter(Boolean)
  if(rows.length===0||rows.length>96||rows.some(l=>unsafe.test(l)||/^(?:第\s*[一二三四五六七八九十两\d]+\s*[页幕张]|#|呃|[<>]|[\x60]{3})/u.test(l)))return
  if(wanted!==undefined&&(!Number.isInteger(wanted)||wanted<1||wanted>16))return
  const outlined=outline(rows,video)
  if(outlined&&outlined.length<=16&&(!wanted||wanted===outlined.length))return outlined
  const cover=rows.length>1&&bare.test(rows[0])&&!/[：:]/u.test(rows[0])&&!numbered.test(rows[0])?rows.shift():''
  const phrases=rows.flatMap((text,p)=>sentences(text.replace(numbered,'').trim()).map(t=>({t,p})))
  if(!phrases.length||phrases.length>96||phrases.some(({t})=>t.length>(video?64:116)))return
  const n=phrases.length,ideal=video?1.5:2.5,max=video?3:6
  const possible=new Map()
  for(let i=0;i<n;i++){
    for(let j=i+1;j<=Math.min(n,i+max);j++){
      const selected=phrases.slice(i,j)
      const lead=!i&&cover?[cover,selected[0].t]:heading(selected[0].t,j-i>1)
      if(!lead)continue
      const [title,part]=lead
      const bullets=[part,...selected.slice(1).map(s=>s.t)].filter(Boolean)
      if(!fitting(bullets,video)||!title.trim())continue
      // Prefer paragraph boundaries, balanced reading lengths and a short
      // cover. Never reorder notes or split one in the middle of a quantity.
      const split=j<n&&phrases[j-1].p===phrases[j].p
      const cost=(split?4:0)+(j-i-ideal)**2+(!i&&bullets.length>1?3:0)+
        Math.max(0,bullets.join('').length-(video?26:100))*.1
      possible.set(i+':'+j,{cost,slide:{title:title.trim(),bullets}})
    }
  }
  const dp=[new Map([[0,{cost:0,slides:[]}]])]
  let best
  for(let k=1;k<=Math.min(n,wanted||16);k++){
    const next=new Map()
    for(const [i,state] of dp[k-1]){
      for(let j=i+1;j<=Math.min(i+max,n);j++){
        const item=possible.get(i+':'+j)
        if(!item)continue
        const cost=item.cost+state.cost
        if(next.has(j)&&next.get(j).cost<=cost)continue
        next.set(j,{cost,slides:[...state.slides,item.slide]})
      }
    }
    dp.push(next)
    if(!next.has(n)||wanted&&k!==wanted)continue
    const plan=next.get(n)
    if(!best||plan.cost<best.cost)best=plan
  }
  return best?.slides
}
