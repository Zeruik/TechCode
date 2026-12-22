// End offsets are UTF-16 indices. Never split a surrogate pair or infer
// playback from a timer. Missing acknowledgements lose context, never add it.
export function speechEnds(text){
  const ends=[]
  let offset=0,start=0
  for(const char of text){
    offset+=char.length
    if(/[。！？!?；;\n]/u.test(char)||offset-start>=56){
      if(text.slice(start,offset).trim())ends.push(offset)
      start=offset
    }
  }
  if(text.slice(start).trim())ends.push(text.length)
  else if(ends.length)ends[ends.length-1]=text.length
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
