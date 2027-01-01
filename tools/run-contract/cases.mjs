// Independent finite oracle for the v1 phase decision only. There is no
// decoder for files, user text, model input or authorization data here.
export const phases=['fresh','queued','running','waiting','checking','stopping','done','failed','stopped','unknown']
export const actions=['enqueue','start','wait','resume','verify','pass','fail','stop','cancelled','recover']
export const reasons=['queue','request','review','result','verified','error','cancel','restart','pending-effect']
export const reject=255

// Each positive row has to be reviewed, including the uncertain branches.
// All other combinations are denials, including invalid tags.
const allowed=[
  ['fresh','enqueue','queue','queued'],
  ['queued','start','request','running'],
  ['running','wait','review','waiting'],
  ['waiting','resume','review','running'],
  ['running','verify','result','checking'],
  ['checking','pass','verified','done']
]
for(const from of ['running','waiting','checking']){
  allowed.push([from,'fail','error','failed'],[from,'fail','pending-effect','unknown'])
}
for(const from of ['queued','running','waiting','checking'])allowed.push([from,'stop','cancel','stopping'])
allowed.push(['stopping','cancelled','cancel','stopped'],['stopping','cancelled','pending-effect','unknown'])
for(const from of ['queued','running','waiting','checking','stopping']){
  allowed.push([from,'recover','restart','stopped'],[from,'recover','pending-effect','unknown'])
}

export function cases(){
  const expected=new Map()
  for(const [phase,action,cause,target] of allowed){
    const key=[phase,action,cause].join('/')
    if(expected.has(key)||!phases.includes(phase)||!actions.includes(action)||
       !reasons.includes(cause)||!phases.includes(target))throw Error('Invalid specification row')
    expected.set(key,target)
  }
  const result=[]
  for(const phase of [...phases,'other'])
    for(const action of [...actions,'other'])
      for(const reason of [...reasons,'other']){
        const target=expected.get([phase,action,reason].join('/'))
        result.push({phase,action,reason,target})
      }
  return result
}
