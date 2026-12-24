import {returnedTool} from './run-projection.mjs'
// In-band optional metadata. Keep only a possible delimiter prefix while
// streaming, so normal text never waits for a complete line.
export const marker='⟦TC_NEXT⟧'
export function safeSuggestion(raw){
  if(typeof raw!=='string'||raw.length>140)return ''
  const text=raw.trim()
  if(!/^[\p{L}¿¡][\p{L}\p{M}\p{N} ,.!?、。，！？'’“”()-]*$/u.test(text)||
    /sk-|\w{26}|[a-z0-9]\.[a-z]{2,}\b|\p{Default_Ignorable_Code_Point}/iu.test(text))return ''
  if(/用户|您|需要我|我可以帮|我能帮|要我|我来帮|我建议你|你(?:可以|应该|想让|希望我|需要我)|\b(the user|you can|you might|would you like|shall I|should I|I can help|do you want me)\b/i.test(text))return ''
  return text
}
export function suggestionStream(emit){
  let tail='',hint=null,duplicate=false,visible=false,found=false
  const output=text=>{if(text){visible||=!!text.trim();emit(text)}}
  return {
    add(text){
      let buffer=tail+text
      tail=''
      while(buffer){
        if(hint!=null){
          const line=buffer.indexOf('\n')
          hint=(hint+buffer.slice(0,line<0?buffer.length:line)).slice(0,141)
          if(line<0)return
          buffer=buffer.slice(line+1)
          tail='\n'
          if(!buffer.trim())return
          duplicate=true;hint=null;tail=''
          output('\n')
        }
        const index=buffer.indexOf(marker)
        if(index>=0){
          output(buffer.slice(0,index))
          duplicate||=found;found=true;hint=''
          buffer=buffer.slice(index+marker.length)
          continue
        }
        const i=buffer.lastIndexOf(marker[0])
        if(i>=0&&marker.startsWith(buffer.slice(i))){
          tail=buffer.slice(i);output(buffer.slice(0,i))
        }else output(buffer)
        return
      }
    },
    finish(){
      if(hint===null)output(tail)
      return {found,visible,suggestion:visible&&!duplicate?safeSuggestion(hint):''}
    }
  }
}
// Preserve the order of text and tool blocks, including DeepSeek's ephemeral
// reasoning blocks. Never parse hidden reasoning or tool arguments.
export function cleanBlocks(blocks){
  let target
  const filter=suggestionStream(s=>target.text+=s)
  for(const block of blocks)if(block.type==='text'){
    const raw=block.text
    target=block;block.text='';filter.add(raw)
  }
  filter.finish()
  for(let i=blocks.length-1;i>=0;i--)if(blocks[i].type==='text'&&!blocks[i].text.trim())blocks.splice(i,1)
}
export function nextPrompt(turn,tr){
  if(turn?.status!=='done'||turn.timer)return ''
  const saved=safeSuggestion(turn.suggestion)
  if(saved)return saved
  if(turn.plan)return tr('这份方案还有哪些风险？')
  const tools=turn.items.filter(returnedTool)
  if(tools.some(i=>i.tool==='CreateOffice'&&i.verifiedParagraphs))return tr('帮我对照原始资料，检查文档里有没有遗漏或写错的地方。')
  if(tools.some(i=>['Edit','Write'].includes(i.tool)))return tr('怎么验证这些改动？')
  if(tools.length)return tr('根据这些结果，你建议下一步做什么？')
  return tr('能举个具体例子吗？')
}
