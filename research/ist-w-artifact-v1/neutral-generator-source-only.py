"""Neutral W receipt-only fixture generator proposal, NOT a DOCX effect study.
No historical records, observer code, private expected or actual DOCX inputs.
Fresh output only; do not run until reviewed. Standard-library Python 3.
"""
import hashlib
import json
from pathlib import Path
import sys

PATHS=["A/report.docx","B/report.docx"]
TOOL="python-docx/1.2.0"  # historical protocol token, NOT a real tool invocation

def enc(x):
    return json.dumps(x,sort_keys=True,separators=(",",":"),ensure_ascii=True,allow_nan=False).encode("ascii")
def sha(b):
    return hashlib.sha256(b).hexdigest()
def frame(x):
    return enc(x)+b"\n"
def clone(x):
    return json.loads(enc(x))
def put(path,b):
    with path.open("xb") as f:f.write(b)
    if path.read_bytes()!=b:raise RuntimeError("write readback")
def init(label):
    return {"paragraphs":[f"{label}-paragraph-{i}" for i in range(5)],
            "table":[[f"{label}-cell-{r}-{c}" for c in range(2)] for r in range(4)]}
def transform(v,edits):
    out=clone(v)
    for e in edits:
        if e["kind"]=="paragraph":out["paragraphs"][e["index"]]=e["value"]
        else:out["table"][e["row"]][e["col"]]=e["value"]
    return out

def block(i):
    rid=f"T{i:02d}"
    header={"schema":"W-DOCX-transfer/1","block":rid,"paths":PATHS,"policy":"RECEIPT-ONLY/1"}
    rows=[header]; views={p:init(f"{rid}-{p[0]}") for p in PATHS}
    versions={p:0 for p in PATHS}; rev=0; head=sha(enc(header))
    def observe(p):
        # Explicitly a synthetic content identity, not an observed DOCX-file hash.
        token={"origin":"NEUTRAL_SYNTHETIC_NOT_DOCX","block":rid,"path":p,
               "revision":versions[p],"view":views[p]}
        return {"view":clone(views[p]),"observed_sha256":sha(enc(token))}
    def append(p,op,intent=None):
        nonlocal rev,head
        returned=observe(p) if op=="read" else None
        if op!="read":
            views[p]=transform(views[p],intent);versions[p]+=1
        r={"seq":rev,"op":op,"path":p,"status":"returned","returned":returned,"tool":TOOL}
        rev+=1
        q={"type":"append","block":rid,"revision":rev,"parent":head,"receipt":r,"intent":intent}
        rows.append(q);head=sha(enc(q))
    def query():
        rows.append({"type":"query","block":rid,"handle":{"revision":rev,"digest":head},"target":"HEAD","surface":"all"})
    a,b=PATHS
    primary=[{"kind":"paragraph","index":0,"value":rid+"-new-title"},
             {"kind":"cell","row":1,"col":1,"value":rid+"-new-cell"}]
    note=[{"kind":"paragraph","index":4,"value":rid+"-new-note"}]
    append(a,"read");query();append(b,"read");append(a,"edit_primary",primary);query()
    if i in (2,4,6,8):
        # Inject a new DECLARED simulated view at the next visible read,
        # not a tool write or hidden actual document operation.
        views[a]["table"][1][1]=rid+"-different-declared-cell";versions[a]+=1
    append(a,"read");query()
    if i<=4:
        append(b,"edit_note",note);append(b,"read");append(a,"read");query()
    else:
        append(b,"read");views[a]["paragraphs"][4]=rid+"-later-declared-view";versions[a]+=1
        append(a,"read");query();query()
    expected=(7,4) if i<=4 else (6,5)
    if (sum(r.get("type")=="append" for r in rows),sum(r.get("type")=="query" for r in rows))!=expected:
        raise RuntimeError("neutral counts")
    return b"".join(frame(r) for r in rows)

def main(argv):
    if len(argv)!=2:raise SystemExit("usage: neutral_generator.py /absolute/fresh/neutral-root")
    root=Path(argv[1])
    if not root.is_absolute() or root.parent.resolve(strict=True)!=root.parent or root.exists():
        raise SystemExit("fresh absolute path required")
    root.mkdir(mode=0o700)
    public=root/"public"; derivation=root/"derivation"
    public.mkdir(mode=0o700);derivation.mkdir(mode=0o700)
    descriptors=[]
    for i in range(1,9):
        raw=block(i);rid=f"T{i:02d}";name=rid+".projection.jsonl"
        put(public/name,raw)
        descriptors.append({"block":rid,"file":name,"bytes":len(raw),"sha256":sha(raw),
             "headers":1,"appends":7 if i<=4 else 6,"queries":4 if i<=4 else 5})
    origin=frame({"schema":"W-neutral-projection-manifest/1","scope":"SYNTHETIC_DECLARED_VIEWS_NOT_ACTUAL_DOCX",
        "tool_token":"historical compatibility label only","headers":8,"appends":52,"queries":36,"blocks":descriptors})
    ready=frame({"schema":"W-neutral-projection-ready/1","manifest_sha256":sha(origin),
                 "status":"GENERATED_UNADJUDICATED"})
    put(derivation/"neutral-manifest.json",origin);put(derivation/"neutral-ready.json",ready)
    # The historical driver's two projection hash fields link this NEW neutral derivation.
    # Never use historical hashes for newly generated input.
    lock=frame({"schema":"W-DOCX-formal-public-lock/1","projection_manifest_sha256":sha(origin),
                "projection_ready_sha256":sha(ready),"blocks":descriptors})
    put(public/"public-lock.json",lock)
    print(json.dumps({"status":"GENERATED_UNADJUDICATED","headers":8,"appends":52,"queries":36,
                      "public_lock_sha256":sha(lock)},sort_keys=True))
if __name__=="__main__":main(sys.argv)
