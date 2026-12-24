import {makeOffice} from '../src/create-office.mjs'
import {unpack,repack,ns} from '../src/office-parts.mjs'

// Same displayed number, different source cells. Only C1 refers to font 1.
export function linkedBook(value=73,{color='FF171717',formula=false,shared=false}={}){
  const parts=unpack(makeOffice({file_path:'统计.xlsx',rows:[['海风',value,value]]}).bytes)
  const change=(file,from,to)=>{
    const raw=Buffer.from(parts[file]).toString()
    if(!raw.includes(from))throw Error('Unexpected worksheet fixture')
    parts[file]=Buffer.from(raw.replace(from,to))
  }
  change('[Content_Types].xml','</Types>','<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>')
  change('xl/_rels/workbook.xml.rels','</Relationships>','<Relationship Id="r2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>')
  const xf=font=>'<xf numFmtId="0" fontId="'+font+'" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
  parts['xl/styles.xml']=Buffer.from('<styleSheet xmlns="'+ns.sheet+'">'+
    '<fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><sz val="11"/><color rgb="'+color+'"/><name val="Arial"/></font></fonts>'+
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'+
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'+
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
    '<cellXfs count="2">'+xf(shared?1:0)+xf(1)+'</cellXfs>'+
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>')
  change('xl/worksheets/sheet1.xml','<c r="C1" t="n">','<c r="C1" t="n" s="1">'+(formula?'<f>B1+0</f>':''))
  return repack(parts)
}
