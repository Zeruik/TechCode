"""Prospective independent literal fixture generator; source only, no run yet."""
import hashlib,json,sys,zipfile
from pathlib import Path
from xml.sax.saxutils import escape

CT='http://schemas.openxmlformats.org/package/2006/content-types'
PR='http://schemas.openxmlformats.org/package/2006/relationships'
OD='http://schemas.openxmlformats.org/officeDocument/2006/relationships'
W='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
def enc(v):return json.dumps(v,sort_keys=True,separators=(',',':'),ensure_ascii=True,allow_nan=False).encode()+b'\n'
def sha(b):return hashlib.sha256(b).hexdigest()
def need(x,m):
    if not x:raise ValueError(m)
def read_file(p):
    need(p.is_file() and not p.is_symlink() and p.resolve()==p,'ordinary file')
    return p.read_bytes()
def put(p,b):
    with p.open('xb') as f:f.write(b)
def para(s,sty=None):
    props='' if sty is None else '<w:pPr><w:pStyle w:val="'+sty+'"/></w:pPr>'
    return '<w:p>'+props+'<w:r><w:t xml:space="preserve">'+escape(s)+'</w:t></w:r></w:p>'
def document(d):
    ps=d['paragraphs']; rows=d['table']
    need(len(ps)==5 and len(rows)==4 and all(len(r)==2 for r in rows),'literal fixture dimensions')
    body=para(ps[0],'Title')+para(ps[1],'Heading1')+para(ps[2])+para(ps[3],'Heading1')
    body+='<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid><w:gridCol w:w="3600"/><w:gridCol w:w="3600"/></w:tblGrid>'
    for row in rows:
        body+='<w:tr>'+''.join('<w:tc><w:tcPr><w:tcW w:w="3600" w:type="dxa"/></w:tcPr>'+para(v)+'</w:tc>' for v in row)+'</w:tr>'
    body+='</w:tbl>'+para(ps[4])+'<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>'
    return '<w:document xmlns:w="'+W+'"><w:body>'+body+'</w:body></w:document>'
def files(d):
    return {
        '[Content_Types].xml':'<Types xmlns="'+CT+'"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
        '_rels/.rels':'<Relationships xmlns="'+PR+'"><Relationship Id="rId1" Type="'+OD+'/officeDocument" Target="word/document.xml"/></Relationships>',
        'word/_rels/document.xml.rels':'<Relationships xmlns="'+PR+'"><Relationship Id="rId1" Type="'+OD+'/styles" Target="styles.xml"/></Relationships>',
        'word/document.xml':document(d),
        'word/styles.xml':'<w:styles xmlns:w="'+W+'"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style></w:styles>'
    }
def main():
    need(len(sys.argv)==4,'usage absolute plan expected-plan-sha fresh-output')
    plan=Path(sys.argv[1]); out=Path(sys.argv[3])
    need(plan.is_absolute() and out.is_absolute() and out.parent.resolve()==out.parent,'absolute paths')
    raw=read_file(plan);need(sha(raw)==sys.argv[2],'plan pin')
    p=json.loads(raw); need(enc(p)==raw and p['schema']=='TechCode-W-DOCX-plan/1' and len(p['blocks'])==8,'plan shape')
    out.mkdir(mode=0o700,exist_ok=False)
    members=[]
    try:
        for block in p['blocks']:
            b=out/block['id'];b.mkdir(mode=0o700)
            for label in ('A','B'):
                dst=b/label;dst.mkdir(mode=0o700)
                path=dst/'report.docx'
                with zipfile.ZipFile(path,'x',compression=zipfile.ZIP_STORED) as z:
                    for name,xml in sorted(files(block['docs'][label]).items()):
                        i=zipfile.ZipInfo(name,(2000,1,1,0,0,0));i.compress_type=zipfile.ZIP_STORED
                        i.create_system=3;i.external_attr=0o100600<<16
                        z.writestr(i,xml.encode('utf-8'))
                bb=read_file(path)
                members.append(dict(file=str(path.relative_to(out)),bytes=len(bb),sha256=sha(bb)))
        need(len(members)==16,'source fixture count')
        put(out/'fixture-manifest.json',enc(dict(schema='TechCode-W-DOCX-fixtures/1',plan_sha256=sha(raw),members=members)))
    except Exception:
        # preserve existing prefix, no retry or overwrite
        try:put(out/'STOP.json',enc(dict(status='STOP',completed_members=members)))
        except Exception:pass
        raise
if __name__=='__main__':main()
