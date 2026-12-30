def split0(raw):
    if not raw:return []
    if not raw.endswith(b'\0'):raise ValueError('missing_nul')
    out=raw[:-1].split(b'\0')
    if any(not p for p in out):raise ValueError('empty_token')
    return out
def convert(v,raw,exitcode):
    # v has only declared key list, parser kind and command; no facts/required truth.
    explicit=[];invalid=[]
    lookup={(k[1],k[3]):k for k in v['keys']}
    def push(path,rel,s,origin='explicit'):
        k=lookup.get((path,rel))
        if k is None:
            # Ordinary status may explicitly mark an inapplicable axis '.' for staged deletion.
            if s=='SAME':return
            # Do not silently drop an out-of-scope positive.
            raise ValueError('out_of_scope_explicit')
        explicit.append((k,s,origin))
    try:
        if exitcode!=0:raise ValueError('process_nonzero')
        t=split0(raw)
        if v['kind']=='status':
            for r in t:
                if r.startswith((b'? ',b'! ')):
                    push(r[2:].decode('ascii'),'UNTRACKED' if r[0:1]==b'?' else 'IGNORED','PRESENT')
                    continue
                f=r.split(b' ',8)
                if len(f)!=9 or f[0]!=b'1' or f[2]!=b'N...':raise ValueError('status_type')
                xy=f[1]
                if len(xy)!=2 or any(c not in b'.AMD' for c in xy) or xy==b'..':raise ValueError('xy')
                if any(x not in (b'100644',b'000000') for x in f[3:6]):raise ValueError('mode')
                if any(len(x)!=40 or any(c not in b'0123456789abcdef' for c in x) for x in f[6:8]):
                    raise ValueError('oid_syntax')
                p=f[8].decode('ascii')
                if not p or not any((p,z) in lookup for z in ('HI','IW')):raise ValueError('status_path')
                for rel,c in zip(('HI','IW'),xy):
                    push(p,rel,'SAME' if c==46 else chr(c))
        else:
            if len(t)%2:raise ValueError('diff_arity')
            for i in range(0,len(t),2):
                s,p=t[i:i+2]
                if s not in (b'A',b'M',b'D'):raise ValueError('diff_status')
                push(p.decode('ascii'),v['kind'],s.decode('ascii'))
    except (ValueError,UnicodeError) as e:
        invalid.append(str(e))
    # Successful documented complete tracked change listing only. Derive SAME from *eligible* omission,
    # not from expected fact/endpoint equality. Membership omission remains missing, never PRESENT/SAME.
    if not invalid:
        present={k for k,s,o in explicit}
        for k in v['keys']:
            if k[3] in ('HI','IW','HW') and k not in present:
                explicit.append((k,'SAME','complete_omission'))
    return explicit,invalid
