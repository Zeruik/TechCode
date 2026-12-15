"""Offline fixture contract. File paths are fixed by the runner and never supplied by a model."""
import copy
import hashlib
import json
import os
import re

NAMES = ('original.blend','preview.blend','before.png','after.png')

def require(ok,why):
    if not ok:
        raise ValueError(why)

def digest(value):
    return hashlib.sha256(json.dumps(value,ensure_ascii=False,allow_nan=False,sort_keys=True,
                                     separators=(',',':')).encode('utf-8')).hexdigest()

def plain(path):
    return path.is_file() and not path.is_symlink() and not getattr(path,'is_junction',lambda:False)()

def file_hash(path):
    require(plain(path) and path.stat().st_size<=32*1024*1024,'outside the small lab file contract')
    return hashlib.sha256(path.read_bytes()).hexdigest()

def save_record(path,record):
    with path.open('x',encoding='utf-8') as f:
        json.dump(record,f,ensure_ascii=False,sort_keys=True,indent=2)
        f.flush()
        os.fsync(f.fileno())

def read_record(root,name):
    p=root/name
    require(plain(p) and p.stat().st_size<=256*1024,'invalid record')
    return json.loads(p.read_text(encoding='utf-8'))

def target(before,uid):
    require(before['mode']=='OBJECT','leave editing mode and review again')
    require(isinstance(uid,str) and re.fullmatch('[0-9a-f]{32}',uid),'object ID required')
    require(before['selected']==[uid] and before['active']==uid,'wrong selection')
    objects=before['objects']
    require(len({o['id'] for o in objects})==len(objects),'ambiguous object ID')
    matches=[o for o in objects if o['id']==uid and o['kind']=='MESH']
    require(len(matches)==1,'object no longer present')
    return matches[0]

def verify(before,after,uid):
    expected=copy.deepcopy(before)
    moved=target(expected,uid)
    for prop in ['local','world']:
        moved[prop][0][3]+=0.5
    require(digest(expected)==digest(after),'movement differed or a protected property changed')
    return {'id':uid,'axis':'X','units':'Blender','from':target(before,uid)['world'][0][3],
            'to':moved['world'][0][3]}

def make_plan(root,before,after,uid):
    change=verify(before,after,uid)
    hashes={name:file_hash(root/name) for name in NAMES}
    require(hashes['before.png']!=hashes['after.png'],'no visual change')
    return {'v':1,'instance':root.name,'action':'verify-and-export-copy','files':hashes,
            'before':before,'after':after,'change':change}

def check(root,consent):
    plan=read_record(root,'review.json')
    require(plan['instance']==root.name and digest(plan)==consent,'preview approval does not match')
    require(not (root/'revoked').exists(),'approval revoked')
    require(plan==make_plan(root,plan['before'],plan['after'],plan['change']['id']),'a source or preview changed')
    return plan

def promote(root,consent,before,after):
    # Source has never been opened for writing. Preserve failures for reconciliation.
    plan=check(root,consent)
    current=make_plan(root,before,after,plan['change']['id'])
    require(digest(current)==consent,'reopened document does not match preview')
    require(not (root/'result.blend').exists(),'existing result preserved')
    save_record(root/'claim.json',{'id':consent,'state':'check result before proceeding'})
    staging=root/'exporting.blend'
    with staging.open('xb') as out:
        out.write((root/'preview.blend').read_bytes())
        out.flush()
        os.fsync(out.fileno())
    require(file_hash(staging)==plan['files']['preview.blend'],'copy mismatch')
    check(root,consent)
    os.link(staging,root/'result.blend')
    staging.unlink()

def receipt(root,consent,before,after):
    plan=check(root,consent)
    require(read_record(root,'claim.json')['id']==consent,'unknown previous write')
    require(plan['files']['preview.blend']==file_hash(root/'result.blend'),'output is not the approved copy')
    require(digest(before)==digest(plan['before']),'original changed')
    change=verify(before,after,plan['change']['id'])
    require(digest(after)==digest(plan['after']),'modified output')
    return {'state':'verified','approval':consent,'change':change,
            'sha256':file_hash(root/'result.blend'),'original':file_hash(root/'original.blend')}
