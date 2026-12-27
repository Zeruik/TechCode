// PDF.js may ask for a CMap for a non-embedded CJK font or one of the
// standard PDF fonts. Choose a fixed local module, never a document URL.
// The maps are loaded on first use, outside the startup bundle. A fresh byte
// array is required on each call because the worker takes ownership.
export class BundledPdfData {
  async fetch({kind,filename}){
    const map=kind==='cMapUrl'
    const valid=map?/^[A-Za-z0-9_-]+\.bcmap$/:/^[A-Za-z0-9_-]+\.(?:ttf|pfb)$/
    if((!map&&kind!=='standardFontDataUrl')||typeof filename!=='string'||!valid.test(filename))
      throw Error('Unsupported local PDF resource')
    const source=map?'./pdf-cmaps.js':'./pdf-basefonts.js'
    const {default:data}=await import(source)
    if(!Object.hasOwn(data,filename))throw Error('Missing local PDF resource')
    return Uint8Array.fromBase64(data[filename])
  }
}

export function pdfOptions(data){
  return {data,isEvalSupported:false,useSystemFonts:true,disableAutoFetch:true,useWasm:false,
    maxImageSize:25000000,BinaryDataFactory:BundledPdfData,cMapPacked:true,useWorkerFetch:false}
}
