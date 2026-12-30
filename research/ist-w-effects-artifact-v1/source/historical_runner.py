"""Actual local DOCX runner proposal. No TechCode app, model, network or paid operation."""
import base64,csv,hashlib,json,os,sys
from pathlib import Path
PYROOT=Path('/opt/codex/runtimes/codex-primary-runtime/dependencies/python')
SITE=PYROOT/'lib/python3.12/site-packages'
RUNTIME='ffa91f4fb142089dcfe1b2b874ce8641ef1a6f55c2505b8a81ca687ed7b8e796'
DISTS={
'python_docx-1.2.0.dist-info':(221,'849046fd5c3d0d1667b43abd999c0b319d6d67a0db65d00d6c219643903e972a','d36b027d0e8d92884db1a88cb70125fd5eb5537f61af1f12f7d7874889179c0f'),
'lxml-6.1.1.dist-info':(205,'9d1cd3b82927f6d03ca9ab758f5af74ce7f7edc7b66a53a114479e72baa2578e','50a352deb0b5b66e6d8dd45f24ba6de1ed14a754b75068e1798805443ea50b84'),
'typing_extensions-4.16.0.dist-info':(7,'78f74ed46a377d6e1debed78b3e994ff9cfe02a529d393d7c8ab80989bd25079','6eb78179a87ed4cdd779f7cc50d9af7c6beec092689bca01cbe71d0f13e6a175')}
def need(ok,why):
    if not ok:raise ValueError(why)
def sha(b):return hashlib.sha256(b).hexdigest()
def enc(v):return json.dumps(v,sort_keys=True,separators=(',',':'),ensure_ascii=True,allow_nan=False).encode()+b'\n'
def rb(p):
    need(p.is_absolute() and p.is_file() and not p.is_symlink() and p.resolve()==p,'ordinary file')
    return p.read_bytes()
def put(p,b):
    with p.open('xb') as f:f.write(b);f.flush();os.fsync(f.fileno())
    need(rb(p)==b,'readback pin')
def emit(f,obj):
    f.write(enc(obj));f.flush();os.fsync(f.fileno())
def read_json(path,pin):
    raw=rb(path);need(sha(raw)==pin,'lock mismatch')
    o=json.loads(raw);need(enc(o)==raw,'noncanonical JSON');return o,raw
def dependency_manifest():
    need(sha(rb(Path(sys.executable).resolve()))==RUNTIME,'trusted runtime')
    result={}
    for n,(num,rec_pin,complete_pin) in DISTS.items():
        rec=SITE/n/'RECORD';raw=rb(rec);need(sha(raw)==rec_pin,'RECORD pin')
        rows=list(csv.reader(raw.decode('utf-8').splitlines()));need(len(rows)==num,'RECORD total')
        manifest=[]; paths=set()
        for rel,hs,size in rows:
            p=(SITE/rel).resolve();need(p.is_relative_to(PYROOT),'distribution path boundary')
            b=rb(p);digest=sha(b)
            if hs:need(hs=='sha256='+base64.urlsafe_b64encode(bytes.fromhex(digest)).decode().rstrip('=') and (not size or int(size)==len(b)),'wheel RECORD mismatch')
            need(rel not in paths,'duplicate distribution path');paths.add(rel)
            manifest.append(dict(path=rel,bytes=len(b),sha256=digest,record_hashed=bool(hs)))
        need(sha(enc(manifest))==complete_pin,'complete installed manifest pin')
        for top in {p.split('/')[0] for p in paths if not p.startswith('../') and not p.startswith('__pycache__/')}:
            q=SITE/top
            members=[q] if q.is_file() else q.rglob('*')
            for f in members:
                need(not f.is_symlink(),'symlink in owned distribution tree')
                if f.is_file():need(str(f.relative_to(SITE)) in paths,'unrecorded distribution file')
        result[n]=manifest
    return result
def normalized(doc):
    # Ordinary document tool's returned view only; separate implementation checks raw OOXML.
    return dict(paragraphs=[p.text for p in doc.paragraphs],
                table=[[c.text for c in row.cells] for row in doc.tables[0].rows])
def source_lock(path,expected,planpath,plan_raw,fixture_root,fm_raw,out):
    lk,raw=read_json(path,expected)
    need(set(lk)=={'schema','scope','run_root','runtime','plan','fixtures','sources','dependencies'} and
         lk['schema']=='TechCode-W-DOCX-source-lock/2' and
         lk['scope']=='EXTERNAL_LOCAL_DOCX_NOT_TECHCODE_NATIVE' and lk['run_root']==str(out),'source lock shape')
    exe=Path(sys.executable).resolve();exe_b=rb(exe)
    need(lk['runtime']==dict(path=str(exe),bytes=len(exe_b),sha256=RUNTIME,version=sys.version),'runtime lock')
    need(lk['plan']==dict(path=str(planpath),bytes=len(plan_raw),sha256=sha(plan_raw)),'source-lock plan')
    need(lk['fixtures']==dict(root=str(fixture_root),manifest=dict(path=str(fixture_root/'fixture-manifest.json'),bytes=len(fm_raw),sha256=sha(fm_raw))),'source-lock fixtures')
    need(set(lk['sources'])=={'fixture_generator','runner','oracle','instrument_controls'},'source lock inventory')
    for key,pin in lk['sources'].items():
        px=Path(pin['path']);bb=rb(px)
        need(pin==dict(path=str(px),bytes=len(bb),sha256=sha(bb)),'source lock '+key)
    need(lk['sources']['runner']['path']==str(Path(__file__).resolve()),'exact runner source path')
    need(lk['dependencies']=={n:dict(files=x[0],record_sha256=x[1],complete_manifest_sha256=x[2]) for n,x in DISTS.items()},'dependency lock')
    return lk,raw

def partial_snapshot(work,snaps,step):
    # Failure evidence only: never convert missing/partial bytes to successful readback.
    observations={}
    for label in ('A','B'):
        p=work/label/'report.docx';name=f'{step}-{label}.docx'
        if not p.exists() and not p.is_symlink():
            observations[label]=dict(status='missing')
            continue
        try:
            b=rb(p)
        except Exception as e:
            observations[label]=dict(status='unreadable_or_nonordinary',error_type=type(e).__name__)
            continue
        try:
            put(snaps/name,b)
            observations[label]=dict(status='captured_unadjudicated_bytes',file=name,bytes=len(b),sha256=sha(b))
        except Exception as e:
            observations[label]=dict(status='capture_failed',bytes=len(b),sha256=sha(b),error_type=type(e).__name__)
    return observations

def snapshot(work,snaps,step):
    views={}
    for label in ('A','B'):
        b=rb(work/label/'report.docx');name=f'{step}-{label}.docx'
        put(snaps/name,b)
        views[label]=dict(file=name,bytes=len(b),sha256=sha(b))
    return views
def main():
    need(len(sys.argv)==9 and sys.flags.isolated and sys.flags.dont_write_bytecode and sys.flags.no_site,'usage plan plan-sha fixtures manifest-sha fresh-output runner-sha source-lock source-lock-sha; isolated flags')
    planpath=Path(sys.argv[1]);fixture_root=Path(sys.argv[3]);out=Path(sys.argv[5])
    need(planpath.is_absolute() and fixture_root.is_absolute() and out.is_absolute(),'absolute paths')
    need(out.parent.resolve()==out.parent and fixture_root.resolve()==fixture_root,'ordinary directory')
    need(fixture_root not in out.parents and out not in fixture_root.parents and out!=fixture_root,'separate roots')
    need(sha(rb(Path(__file__).resolve()))==sys.argv[6],'runner source pin')
    plan,plan_raw=read_json(planpath,sys.argv[2]);fm,fm_raw=read_json(fixture_root/'fixture-manifest.json',sys.argv[4])
    need(plan['schema']=='TechCode-W-DOCX-plan/1' and len(plan['blocks'])==8,'plan inventory')
    need(fm['schema']=='TechCode-W-DOCX-fixtures/1' and fm['plan_sha256']==sha(plan_raw) and len(fm['members'])==16,'fixture manifest')
    expected_paths={b['id']+'/'+l+'/report.docx' for b in plan['blocks'] for l in ('A','B')}
    need(set(x['file'] for x in fm['members'])==expected_paths,'exact fixture names')
    pins={m['file']:m for m in fm['members']}; originals={}
    for name,m in pins.items():
        b=rb(fixture_root/name);need(len(b)==m['bytes'] and sha(b)==m['sha256'],'fixture pin');originals[name]=b
    # Input files contain only independently audited ordinary generated OOXML.
    lockpath=Path(sys.argv[7]);lk,lockraw=source_lock(lockpath,sys.argv[8],planpath,plan_raw,fixture_root,fm_raw,out)
    need(lk['sources']['runner']['sha256']==sys.argv[6],'runner hash independently locked')
    deps=dependency_manifest()
    out.mkdir(mode=0o700,exist_ok=False)
    completed=[]; phase='setup'
    try:
        put(out/'start.json',enc(dict(schema='TechCode-W-DOCX-run-start/2',plan_sha256=sha(plan_raw),fixture_manifest_sha256=sha(fm_raw),source_freeze_sha256=sha(lockraw),runtime=lk['runtime'],runner_sha256=sys.argv[6],scope='EXTERNAL_LOCAL_DOCX_NOT_TECHCODE_NATIVE')))
        put(out/'installed-dependencies.json',enc(deps))
        # No automatic site processing; load only verified preinstalled package tree.
        sys.path.append(str(SITE))
        import docx
        import lxml
        need(docx.__version__=='1.2.0' and lxml.__version__=='6.1.1','actual imported package versions')
        for block in plan['blocks']:
            phase=block['id']; bd=out/phase;bd.mkdir(mode=0o700)
            work=bd/'work';work.mkdir(mode=0o700);snaps=bd/'evaluator-only';snaps.mkdir(mode=0o700)
            for label in ('A','B'):
                (work/label).mkdir(mode=0o700)
                put(work/label/'report.docx',originals[phase+'/'+label+'/report.docx'])
            with (bd/'adapter-receipts.jsonl').open('xb') as visible,(bd/'custody.jsonl').open('xb') as custody:
                emit(custody,dict(index=-1,status='initial',snapshots=snapshot(work,snaps,'initial')))
                visible_seq=0
                for i,op in enumerate(block['ops']):
                    label=op['label']; path=work/label/'report.docx'
                    # Every operation is an actual ordinary local document library call.
                    status='returned';returned=None
                    try:
                        doc=docx.Document(str(path))
                        if op['op']=='read':
                            returned=dict(view=normalized(doc),observed_sha256=sha(rb(path)))
                        elif op['op']=='edit_primary':
                            doc.paragraphs[0].text=op['title'];doc.tables[0].cell(op['row'],op['col']).text=op['value']
                            need(doc.save(str(path)) is None,'unexpected save return')
                        elif op['op']=='edit_note':
                            doc.paragraphs[4].text=op['note']
                            need(doc.save(str(path)) is None,'unexpected save return')
                        else:raise ValueError('unsupported operation')
                    except Exception as e:
                        status='error'
                        # Retain the actual operation failure before attempting either snapshot.
                        # A failed/missing/partial document must not suppress the receipt.
                        emit(custody,dict(index=i,actor=op['actor'],op=op['op'],path=label+'/report.docx',
                                status=status,error_type=type(e).__name__,snapshot_status='pending_failure_capture'))
                        if op['actor']=='adapter':
                            emit(visible,dict(seq=visible_seq,op=op['op'],path=label+'/report.docx',status=status,returned=None,
                                tool='python-docx/1.2.0',error_type=type(e).__name__))
                        emit(custody,dict(index=i,kind='failure_snapshot_capture',snapshots=partial_snapshot(work,snaps,f'failed-e{i:02}')))
                        raise
                    if op['actor']=='adapter':
                        emit(visible,dict(seq=visible_seq,op=op['op'],path=label+'/report.docx',
                                             status=status,returned=returned,tool='python-docx/1.2.0'))
                        visible_seq+=1
                    # This custody stream is evaluator-only. In W2 hidden edit never enters
                    # public receipt stream; no evidence from this copied read is fed back.
                    try:
                        completed_snapshots=snapshot(work,snaps,f'e{i:02}')
                    except Exception as e:
                        # The ordinary operation already returned. Preserve that exact
                        # fact even for a hidden actor before attempting partial capture.
                        emit(custody,dict(index=i,actor=op['actor'],op=op['op'],path=label+'/report.docx',
                            status='returned',actual_return=returned,visible_count=visible_seq,
                            snapshot_status='failed_after_return',snapshot_error_type=type(e).__name__))
                        emit(custody,dict(index=i,kind='failure_snapshot_capture',
                            snapshots=partial_snapshot(work,snaps,f'partial-e{i:02}')))
                        raise
                    emit(custody,dict(index=i,actor=op['actor'],op=op['op'],path=label+'/report.docx',status=status,
                        visible_count=visible_seq,snapshots=completed_snapshots))
                need(len(block['ops'])==7,'fixed operation count')
            completed.append(dict(block=phase,operations=7,visible=visible_seq,snapshot_files=16))
        phase='postflight'
        need(len(completed)==8 and sum(x['visible'] for x in completed)==52,'fixed actual operation inventory')
        for name,b in originals.items():need(rb(fixture_root/name)==b,'fixture changed')
        need(rb(planpath)==plan_raw and rb(fixture_root/'fixture-manifest.json')==fm_raw,'input locks changed')
        need(rb(lockpath)==lockraw,'source lock changed')
        source_lock(lockpath,sys.argv[8],planpath,plan_raw,fixture_root,fm_raw,out)
        need(enc(dependency_manifest())==enc(deps),'dependency changed')
        put(out/'completion.json',enc(dict(status='COMPLETED_UNADJUDICATED',scope='EXTERNAL_LOCAL_DOCX_NOT_TECHCODE_NATIVE',source_freeze_sha256=sha(lockraw),
            blocks=completed,operations=56,visible_operations=52,external_operations=4,snapshots=128)))
    except Exception as e:
        try:put(out/'STOP.json',enc(dict(status='STOP',phase=phase,error_type=type(e).__name__,completed=completed)))
        except Exception:pass
        raise
if __name__=='__main__':main()
