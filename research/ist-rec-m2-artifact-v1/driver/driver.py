"""Public-only bounded REC M2 subject driver: one arm, one block per process."""
import hashlib, importlib.util, json, os, stat, sys
from pathlib import Path
def need(x):
    if not x: raise RuntimeError("public subject driver gate")
def enc(x):
    return json.dumps(x,sort_keys=True,ensure_ascii=True,separators=(",",":"),allow_nan=False).encode("ascii")
def pairs(items):
    out={}
    for k,v in items:
        need(k not in out);out[k]=v
    return out
def strict_resp(raw):
    need(type(raw) is bytes and raw.endswith(b"\n") and raw.count(b"\n")==1)
    o=json.loads(raw[:-1],object_pairs_hook=pairs)
    need(type(o) is dict and enc(o)+b"\n"==raw)
def read(p):
    p=Path(p)
    need(p.is_absolute() and p.resolve(strict=True)==p)
    st=p.lstat();need(stat.S_ISREG(st.st_mode) and st.st_nlink==1)
    by=p.read_bytes();need(len(by)==st.st_size)
    return by
def pin(rec):
    by=read(rec["path"])
    need(len(by)==rec["size"] and hashlib.sha256(by).hexdigest()==rec["sha256"])
    return by
def counters(subject,arm):
    if arm=="C":
        d=subject.counter_state()
        ans=[[phase,key,val] for phase,row in d.items() for key,val in row.items()]
    else:
        ans=[[phase,key,val] for (phase,key),val in subject.m.n.items()]
    need(all(type(a)==str and type(b)==str and type(n)==int and n>=0 for a,b,n in ans))
    return sorted(ans)
def main():
    need(len(sys.argv)==5 and sys.flags.isolated==1 and sys.flags.no_site==1 and sys.dont_write_bytecode and sys.flags.optimize==0)
    lp=Path(sys.argv[1]);lr=read(lp)
    need(hashlib.sha256(lr).hexdigest()==sys.argv[2])
    lock=json.loads(lr);need(lock["schema"]=="REC-M2-subject-public-plan/1")
    arm=sys.argv[3]; bid=sys.argv[4]
    need(arm in ("B1","B2","C"))
    block=next(x for x in lock["blocks"] if x["id"]==bid)
    raw=pin(block); pin(lock["sources"][arm]);pin(lock["runtime"])
    need(Path(sys.executable).resolve()==Path(lock["runtime"]["path"]))
    need(raw.endswith(b"\n") and b"\r" not in raw)
    lines=[x+b"\n" for x in raw[:-1].split(b"\n")]
    need(len(lines)==block["requests"]+1 and all(len(x)>1 for x in lines))
    outroot=Path(lock["output"]);need(outroot.is_absolute() and outroot.resolve(strict=True)==outroot)
    out=outroot/(arm+"-"+bid);need(not out.exists() and not out.is_symlink())
    os.umask(0o077);out.mkdir(mode=0o700,parents=False,exist_ok=False)
    spec=importlib.util.spec_from_file_location("subject_module",lock["sources"][arm]["path"])
    need(spec is not None and spec.loader is not None)
    mod=importlib.util.module_from_spec(spec);sys.modules[spec.name]=mod;spec.loader.exec_module(mod)
    if arm=="C":
        subject=mod.Subject();need(subject.consume(lines[0]) is None)
    else:
        subject=mod.Subject(arm,lines[0])
    # No private expected/verification in this process. Preserve exact raw return bytes.
    with (out/"response.jsonl").open("xb") as rr, (out/"counters.jsonl").open("xb") as cc:
        cc.write(enc({"ordinal":0,"counters":counters(subject,arm)})+b"\n")
        for ordinal,line in enumerate(lines[1:],1):
            result=subject.consume(line) if arm=="C" else subject.process(line)
            strict_resp(result); rr.write(result); rr.flush()
            cc.write(enc({"ordinal":ordinal,"counters":counters(subject,arm)})+b"\n"); cc.flush()
    state=subject.retained_state_for_instrument() if arm=="C" else subject.audit_state()
    with (out/"final_state_diagnostic.json").open("xb") as f:f.write(enc(state)+b"\n")
    pin(block);pin(lock["sources"][arm]);pin(lock["runtime"]);need(read(lp)==lr)
    print(json.dumps({"status":"SUBJECT_PROCEDURE_COMPLETE","arm":arm,"block":bid,"requests":block["requests"]},sort_keys=True))
if __name__=="__main__":main()
