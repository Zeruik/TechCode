// End offsets are UTF-16 indices. Never split a surrogate pair or infer
// playback from a timer. Missing acknowledgements lose context, never add it.
export const punctuationOnly=value=>/^[\s。，．、：；！？…!?.,;:“”‘’「」『』（）《》【】"'()[\]]+$/u.test(value)
export function speechEnds(text){
  const ends=[]
  let offset=0,start=0,word=false
  for(const char of text){
    offset+=char.length
    word||=!punctuationOnly(char)
    if(/[。！？!?；;\n]/u.test(char)||offset-start>=56){
      // SAPI may return zero samples for punctuation. Attach a trailing
      // mark to a real chunk, and keep a leading mark for the first word.
      if(word)ends.push(offset)
      else if(ends.length)ends[ends.length-1]=offset
      else continue
      start=offset
      word=false
    }
  }
  if(word)ends.push(offset)
  else if(ends.length)ends[ends.length-1]=offset
  return ends
}

// A provider completes a chunk only after playback, never on receipt.
export async function playAnswer(text,locale,turn,play,heard){
  const signal=turn.controller.signal
  let at=0
  for(const end of speechEnds(text)){
    signal.throwIfAborted()
    await play(text.slice(at,end),locale,turn)
    signal.throwIfAborted()
    await heard(end)
    at=end
  }
}
