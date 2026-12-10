// Keep the complete text available during confirmation, without asking the
// renderer to diff or paint a whole book on one page.
export function wordReviewPages(value,max=12000){
  max=Math.max(2,max)
  const text=String(value??'')
  const pages=[]
  for(let start=0;start<text.length;){
    let end=Math.min(start+max,text.length)
    if(end<text.length){
      const newline=text.lastIndexOf('\n',end-1)
      if(newline>=start+Math.floor(max/2))end=newline+1
      else if(/[\uD800-\uDBFF]/.test(text[end-1])&&/[\uDC00-\uDFFF]/.test(text[end]))end--
    }
    pages.push(text.slice(start,end))
    start=end
  }
  return pages.length?pages:['']
}

// Approval content exists only while pending, not in the persisted run record.
export function approvedPatch(patch){
  if(!patch?.wordSections)return patch
  return {wordSectionsReceipt:{chapters:patch.wordSections.chapters,paragraphs:patch.wordSections.paragraphs}}
}
