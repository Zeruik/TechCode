#!/usr/bin/env python3
"""Public-only deterministic fixture generator; REC M2 RevB."""
import hashlib
import json
from pathlib import Path
import sys

def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"),
                      ensure_ascii=True, allow_nan=False).encode("ascii")

def sha(raw):
    return hashlib.sha256(raw).hexdigest()

def invoke(call, path):
    return {"kind": "invoke", "call": call, "path": path}

def returned(call, path):
    return {"kind": "return", "call": call, "path": path,
            "disposition": "returned"}

def proof(call, path, digest, flag):
    out = {"kind": "proof", "call": call, "path": path,
           "digest": digest * 64}
    if flag is not None:
        out["verified"] = flag
    return out

def public_events(history):
    rows = []
    def emit(scope, epoch, event):
        rows.append((scope, epoch, event))
    def triple(scope, epoch, call, path, digest, flag):
        for event in (invoke(call, path), returned(call, path),
                      proof(call, path, digest, flag)):
            emit(scope, epoch, event)
    def filler(first, last):
        for k in range(first, last + 1, 3):
            assert len(rows) == k - 1
            call = f"f{k:03d}"
            flag = (True, None, False)[k % 3]
            triple("B", 1, call, "fill/" + call + ".txt", "a", flag)
    triple("A", 1, "a", "p/a.txt", "a", True)
    triple("B", 1, "a", "p/a.txt", "a", history == "H2")
    filler(7, 13)
    emit("A", 1, invoke("z", "p/z.txt"))
    assert len(rows) == 16
    if history == "H1":
        emit("A", 1, proof("a", "p/a.txt", "a", True))
        emit("A", 1, returned("z", "p/z.txt"))
        emit("A", 1, proof("z", "p/z.txt", "a", None))
        filler(20, 29)
        triple("B", 1, "b", "p/b.txt", "b", True)
        filler(35, 125)
        emit("A", 1, invoke("q", "p/q.txt"))
    elif history == "H2":
        emit("A", 1, invoke("a", "p/a.txt"))
        emit("A", 1, {"kind":"new_epoch", "nextEpoch":2})
        triple("A", 2, "a", "p/a.txt", "a", True)
        emit("A", 2, {"kind":"malformed_required", "marker":"invalid-record"})
        emit("A", 2, {"kind":"new_epoch", "nextEpoch":3})
        triple("A", 3, "a", "p/a.txt", "a", True)
        filler(27, 123)
        triple("B", 1, "z", "p/z.txt", "b", None)
    else:
        raise ValueError("history")
    assert len(rows) == 128
    return rows

def block(history, schedule):
    assert history in ("H1", "H2")
    assert schedule in ("dense", "sparse")
    header = {"schema":"REC-M2/1", "policy":"FINITE-EVIDENCE/1",
              "history":history, "initialScopes":[["A",1],["B",1]],
              "retention":"FIXED128/1"}
    head = {"revision":0, "digest":sha(canonical(header))}
    handles = {0: head.copy()}
    lines = [canonical(header)]
    counts = {"accepted":0, "append_attempt_reject":0, "query":0,
              "checkpoint":0, "reopen":0}
    def add(record, category):
        lines.append(record if type(record) is bytes else canonical(record))
        counts[category] += 1
    def query(surface="all", at=None, historical=False):
        chosen = handles[head["revision"] if at is None else at]
        add({"type":"query", "history":history, "handle":chosen,
             "target":"AS_OF" if historical else "HEAD",
             "surface":surface,
             "expectedHead":None if historical else chosen}, "query")
    def command(kind):
        add({"type":kind, "history":history, "handle":head.copy(),
             "checkpoint":16}, kind)
    def envelope(revision, scope, epoch, event):
        return {"type":"append", "history":history, "revision":revision,
                "parent":head["digest"], "scope":scope, "epoch":epoch,
                "component":revision, "event":event}
    query()
    query()
    for r, (scope, epoch, event) in enumerate(public_events(history), 1):
        obj = envelope(r, scope, epoch, event)
        raw = canonical(obj)
        add(raw, "accepted")
        head = {"revision":r, "digest":sha(raw)}
        handles[r] = head.copy()
        if (schedule == "dense" and r % 16 == 0) or r == 128:
            query()
        if r in (16,17,128):
            for surface in ("all","map","summary","detail","obligations"):
                query(surface)
        if r == 16:
            command("checkpoint")
            command("reopen")
            query()
            query()
        if r == 17:
            query(at=16, historical=True)
            query(at=16)
            query()
        if history == "H2":
            if r in (21,22,23):
                query()
            if r == 22:
                query(at=21, historical=True)
                query(at=21)
                query()
            elif r == 23:
                query(at=22, historical=True)
        if r == 128:
            for at in (16,17,4):
                query(at=at, historical=True)
            query()
        if history == "H1" and r == 17:
            bad = envelope(18, "A", 1, returned("z", "p/z.txt"))
            bad["parent"] = "1"*64 if head["digest"] == "0"*64 else "0"*64
            add(bad, "append_attempt_reject")
            query()
        elif history == "H2" and r == 21:
            add(b"{", "append_attempt_reject")
            query()
        elif history == "H2" and r == 22:
            bad = envelope(23, "A", 2, {"kind":"new_epoch", "nextEpoch":3})
            bad["component"] = 22
            add(bad, "append_attempt_reject")
            query()
    target = {("H1","dense"):166, ("H1","sparse"):159,
              ("H2","dense"):175, ("H2","sparse"):168}[history,schedule]
    assert sum(counts.values()) == target
    assert len(lines) == target + 1
    assert counts["accepted"] == 128
    assert counts["append_attempt_reject"] == (1 if history == "H1" else 2)
    assert counts["checkpoint"] == counts["reopen"] == 1
    raw = b"\n".join(lines) + b"\n"
    assert raw.count(b"\n") == target + 1
    return raw, counts

def main(argv):
    if len(argv) != 2:
        raise SystemExit("usage: public_generator.py NEW_OUTPUT_DIRECTORY")
    dest = Path(argv[1])
    # Normal caller selects an authorized, fresh disjoint local scratch leaf.
    # No overwrite of existing files, no reads from subjects or evaluator.
    dest.mkdir(parents=False, exist_ok=False)
    entries = []
    for hist in ("H1","H2"):
        for schedule in ("dense","sparse"):
            raw, counts = block(hist, schedule)
            name = f"{hist}-{schedule}.jsonl"
            with (dest / name).open("xb") as fp:
                fp.write(raw)
            entries.append({"file":name,"history":hist,"schedule":schedule,
                            "sha256":sha(raw),"bytes":len(raw),
                            "transport_lines":raw.count(b"\n"),
                            "requests":sum(counts.values()),"counts":counts})
    assert sum(x["requests"] for x in entries) == 668
    assert sum(x["transport_lines"] for x in entries) == 672
    manifest = {"schema":"REC-M2-public-input-manifest/1","blocks":entries}
    with (dest / "public-manifest.json").open("xb") as fp:
        fp.write(canonical(manifest) + b"\n")

if __name__ == "__main__":
    main(sys.argv)
