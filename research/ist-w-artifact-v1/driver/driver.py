"""W DOCX public-only 24-process formal controller proposal, source only.
No oracle, raw receipt provenance, hidden event, native docs or live provider.
Separate independently frozen source/runtime/public pin approval before execution.
"""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import types

ARMS = ("B1", "B2", "C")
BLOCKS = tuple("T%02d" % n for n in range(1, 9))
SOURCE = {
    "B1": ("B1.py", 16877, "485387df44f67e59c8ba74d576e468af1669308605e088aa549248fd40853cd4"),
    "B2": ("B2.py", 15354, "ecbb545bece1c299e988da964473888314a3d5ef735f9b6dca099b583aaa9cd7"),
    "C": ("C.py", 17815, "bc3258cd286d64bed626ad1af84a32fcd431d130630dd1e4d11c14440da31b51"),
    "CA": ("CA.py", 2402, "e3e8e285d1a7f0b897b3aacbbd4ee45ebadbe086ce6275380e3d94942e9527fd"),
}
SCHEMA = "W-DOCX-formal-public-lock/1"
LIMIT = 2 * 1024 * 1024
PIN_NAME = "public-lock.json"

class Halt(Exception):
    pass

def require(ok, why):
    if not ok:
        raise Halt(why)

def sha(b):
    return hashlib.sha256(b).hexdigest()

def canon(o):
    return json.dumps(o, ensure_ascii=True, sort_keys=True, separators=(",", ":"),
                      allow_nan=False).encode("ascii")

def line(o):
    return canon(o) + b"\n"

def pairs(xs):
    d = {}
    for k, v in xs:
        require(k not in d, "DUPLICATE_JSON_KEY")
        d[k] = v
    return d

def parse(raw):
    require(type(raw) is bytes and raw.endswith(b"\n"), "MISSING_LF")
    o = json.loads(raw.decode("ascii"), object_pairs_hook=pairs)
    require(line(o) == raw, "NONCANONICAL_JSON")
    return o

def fields(o, keys):
    return type(o) is dict and set(o) == set(keys)

def hex64(s):
    return type(s) is str and len(s) == 64 and all(c in "0123456789abcdef" for c in s)

def integer(x, n):
    return type(x) is int and x == n

def b64(b):
    return None if b is None else base64.b64encode(b).decode("ascii")

def un64(s):
    if s is None:
        return None
    require(type(s) is str, "BAD_BASE64")
    raw = base64.b64decode(s, validate=True)
    require(b64(raw) == s, "NONCANONICAL_BASE64")
    return raw

def rows(raw):
    p = raw.split(b"\n")
    return [x + b"\n" for x in p[:-1]] + ([p[-1]] if p[-1] else [])

def seal(b):
    return {"bytes": len(b), "sha256": sha(b)}

def ordinary_directory(value):
    p = Path(value)
    require(p.is_absolute() and p.resolve(strict=True) == p and p.is_dir()
            and not p.is_symlink(), "DIRECTORY_NOT_ORDINARY")
    return p

def read_file_at(fd, name):
    require(name not in ("", ".", "..") and "/" not in name and "\\" not in name,
            "UNSAFE_FILENAME")
    f = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=fd)
    try:
        a = os.fstat(f)
        require(stat.S_ISREG(a.st_mode) and a.st_nlink == 1 and 0 < a.st_size <= LIMIT,
                "BAD_PUBLIC_FILE")
        chunks = []
        while sum(map(len, chunks)) < a.st_size:
            chunk = os.read(f, min(65536, a.st_size - sum(map(len, chunks))))
            require(bool(chunk), "SHORT_PUBLIC_FILE")
            chunks.append(chunk)
        require(os.read(f, 1) == b"", "PUBLIC_FILE_GREW")
        z = os.fstat(f)
        require((a.st_dev,a.st_ino,a.st_size,a.st_mtime_ns,a.st_ctime_ns) ==
                (z.st_dev,z.st_ino,z.st_size,z.st_mtime_ns,z.st_ctime_ns),
                "PUBLIC_FILE_CHANGED")
        return b"".join(chunks)
    finally:
        os.close(f)

def read_dir(path, names):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        require(set(os.listdir(fd)) == set(names), "NONEXACT_PUBLIC_DIRECTORY")
        result = {n: read_file_at(fd, n) for n in names}
        require(set(os.listdir(fd)) == set(names), "PUBLIC_DIRECTORY_CHANGED")
        return result
    finally:
        os.close(fd)

def put(path, raw):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(raw)
        f.flush()
        os.fsync(f.fileno())

def flushdir(path):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)

def check_source(key, raw):
    _, n, d = SOURCE[key]
    require(len(raw) == n and sha(raw) == d, "SOURCE_PIN_MISMATCH:" + key)

def check_public(lock_raw, pin, public):
    require(hex64(pin) and sha(lock_raw) == pin, "PUBLIC_LOCK_PIN_MISMATCH")
    lock = parse(lock_raw)
    require(fields(lock, ("schema","projection_manifest_sha256","projection_ready_sha256","blocks"))
            and lock["schema"] == SCHEMA and hex64(lock["projection_manifest_sha256"])
            and hex64(lock["projection_ready_sha256"]) and type(lock["blocks"]) is list
            and len(lock["blocks"]) == 8, "PUBLIC_LOCK_SCHEMA")
    nt = nq = nr = 0
    for block, desc in zip(BLOCKS, lock["blocks"]):
        a = 7 if block in BLOCKS[:4] else 6
        q = 4 if block in BLOCKS[:4] else 5
        name = block + ".projection.jsonl"
        raw = public[name]
        require(fields(desc, ("block","file","bytes","sha256","headers","appends","queries"))
                and desc["block"] == block and desc["file"] == name
                and integer(desc["bytes"], len(raw)) and desc["sha256"] == sha(raw)
                and integer(desc["headers"],1) and integer(desc["appends"],a)
                and integer(desc["queries"],q), "BLOCK_PUBLIC_PIN_MISMATCH:" + block)
        # Structural schedule/count only, not semantic expected results.
        frames = rows(raw)
        require(len(frames) == 1+a+q, "PUBLIC_ROW_COUNT:" + block)
        oo = [parse(f) for f in frames]
        require(type(oo[0]) is dict and oo[0].get("block") == block
                and oo[0].get("schema") == "W-DOCX-transfer/1",
                "PUBLIC_HEADER:" + block)
        kinds = [o.get("type") if type(o) is dict and o.get("block")==block else None
                 for o in oo[1:]]
        require(kinds.count("append")==a and kinds.count("query")==q,
                "PUBLIC_RECORD_KIND:" + block)
        nt += a; nq += q; nr += len(frames)
    require((nt,nq,nr)==(52,36,96), "PUBLIC_TOTALS")
    return lock

def module_from_exact_bytes(name, raw):
    # Only reviewed pinned source provided to this process. No path imports.
    m = types.ModuleType(name)
    sys.modules[name] = m
    exec(compile(raw, "<reviewed-"+name+">", "exec"), m.__dict__)
    return m

def fault(arm, exc, block):
    """Transport actual STOP evidence without semantic result conversion."""
    raw = processed = accepted = response = None
    head = prior = None
    line_index = None
    if arm == "C" and type(exc).__name__ == "CBlockStop":
        raw = exc.offending_raw
        processed = exc.processed_input_prefix
        accepted = exc.accepted_header_and_append_prefix
        response = exc.reply_prefix
        head = exc.subject.now() if exc.subject.header_bytes is not None else None
        line_index = len(rows(processed))
        name = exc.actual_error_type
        message = exc.actual_error
        accepted_kind = "header_and_appends"
    elif arm == "B1" and type(exc).__name__ == "BlockStop":
        raw = exc.offending
        line_index = exc.line_index
        processed = b"".join(rows(block)[:line_index])
        accepted = b"".join(exc.admitted_prefix)
        response = exc.response_prefix
        head = exc.head; prior = exc.prior
        name = type(exc).__name__; message = exc.reason
        accepted_kind = "appends_only"
    elif arm == "B2" and type(exc).__name__ == "InputStop":
        raw = exc.offending_raw
        processed = exc.processed_prefix
        accepted = exc.accepted_append_prefix
        response = exc.response_prefix
        line_index = exc.line_number - 1
        head = exc.head; prior = exc.prior
        name = type(exc).__name__; message = exc.reason
        accepted_kind = "appends_only"
    else:
        name = type(exc).__name__; message = str(exc)
        accepted_kind = None
    return {"schema":"W-DOCX-actual-worker-stop/1", "arm":arm,
            "actual_error_type":name, "actual_error":message, "line_index":line_index,
            "offending_raw_b64":b64(raw), "processed_prefix_b64":b64(processed),
            "accepted_prefix_b64":b64(accepted), "accepted_prefix_kind":accepted_kind,
            "response_prefix_b64":b64(response), "head":head, "prior":prior}

def worker():
    # Child stdin packet: just its arm's pinned source(s) and ONE exact block
    # stream, plus the source-independent transport assertion of that block pin.
    # No manifest, other blocks, raw provenance, expected, or filesystem path.
    arm = None
    block = b""
    try:
        p = parse(sys.stdin.buffer.read())
        require(fields(p, ("arm","source","block_b64","block_sha256"))
                and p["arm"] in ARMS and type(p["source"]) is dict, "WORKER_PACKET")
        arm = p["arm"]
        keys = ("C","CA") if arm == "C" else (arm,)
        require(set(p["source"]) == set(keys), "WORKER_SOURCE_SET")
        src = {k: un64(p["source"][k]) for k in keys}
        for k in keys:
            check_source(k, src[k])
        block = un64(p["block_b64"])
        require(hex64(p["block_sha256"]) and sha(block)==p["block_sha256"],
                "WORKER_BLOCK_PIN")
        mod = module_from_exact_bytes("reviewed_subject", src[arm])
        if arm == "B1":
            out = mod.process_block(block)
        elif arm == "B2":
            out = mod.run_block(block)
        else:
            adapter = module_from_exact_bytes("reviewed_adapter", src["CA"])
            out = adapter.run_block(block, mod.Subject)
        require(type(out) is bytes, "SUBJECT_RETURN_NOT_BYTES")
        sys.stdout.buffer.write(out)
        sys.stdout.buffer.flush()
        return 0
    except Exception as e:
        # All formal subject STOPs are terminal, no synthetic reply or retry.
        sys.stderr.buffer.write(line(fault(arm, e, block)))
        sys.stderr.buffer.flush()
        return 20

def extract_stop(directory, raw_err, subject_input):
    # Keep exact raw stderr independently even if the transport envelope fails.
    f = parse(raw_err)
    require(type(f) is dict and f.get("schema")=="W-DOCX-actual-worker-stop/1",
            "BAD_WORKER_STOP_ENVELOPE")
    index = f.get("line_index")
    raw_rows = rows(subject_input)
    blobs = {}
    for key in ("offending_raw","processed_prefix","accepted_prefix","response_prefix"):
        blob = un64(f[key+"_b64"])
        if blob is not None:
            blobs[key] = blob
            put(directory/(key+".raw"), blob)
    if index is not None:
        require(type(index) is int and 0<=index<len(raw_rows), "STOP_LOCATOR")
        require(blobs.get("offending_raw")==raw_rows[index], "STOP_OFFENDING_BYTES")
        require(blobs.get("processed_prefix")==b"".join(raw_rows[:index]),
                "STOP_PROCESSED_BYTES")
    return {k:seal(v) for k,v in blobs.items()}

def validate_replies(raw):
    # Structural framing/count only. No edit/read expected comparison,
    # no filtering typed rejections; semantic adjudication is separate.
    r = rows(raw)
    require(len(r)==11, "REPLY_COUNT")
    for frame in r:
        require(type(parse(frame)) is dict, "NONOBJECT_REPLY")
    return len(r)

def main(argv):
    ap = argparse.ArgumentParser()
    ap.add_argument("--source-dir", required=True)
    ap.add_argument("--public-dir", required=True)
    ap.add_argument("--output-dir", required=True)
    ap.add_argument("--driver-sha256", required=True)
    ap.add_argument("--public-lock-sha256", required=True)
    ap.add_argument("--runtime-executable-sha256", required=True)
    ap.add_argument("--runtime-version", required=True)
    args = ap.parse_args(argv)
    self_path = Path(__file__).absolute()
    require(self_path.resolve(strict=True)==self_path and self_path.is_file()
            and not self_path.is_symlink(), "DRIVER_PATH")
    driver = self_path.read_bytes()
    require(hex64(args.driver_sha256) and sha(driver)==args.driver_sha256,
            "DRIVER_PIN")
    runtime_sha = sha(Path(sys.executable).read_bytes())
    require(hex64(args.runtime_executable_sha256) and runtime_sha==args.runtime_executable_sha256
            and sys.version==args.runtime_version, "RUNTIME_PIN")
    source_dir = ordinary_directory(args.source_dir)
    public_dir = ordinary_directory(args.public_dir)
    out = Path(args.output_dir)
    require(out.is_absolute() and out.name not in ("",".",".."), "OUTPUT_PATH")
    parent = ordinary_directory(str(out.parent))
    require(source_dir != public_dir and not source_dir.is_relative_to(public_dir)
            and not public_dir.is_relative_to(source_dir), "SOURCE_PUBLIC_OVERLAP")
    require(all(not parent.is_relative_to(p) and not p.is_relative_to(out)
                for p in (source_dir, public_dir)), "OUTPUT_OVERLAP")
    # Controller preflight reads ONLY allowlisted four reviewed arm files,
    # eight exact public projection streams and one externally locked pin list.
    src = read_dir(source_dir, [v[0] for v in SOURCE.values()])
    by_key = {k:src[v[0]] for k,v in SOURCE.items()}
    for k,raw in by_key.items():
        check_source(k, raw)
    pub = read_dir(public_dir, [PIN_NAME]+[b+".projection.jsonl" for b in BLOCKS])
    lock_raw = pub[PIN_NAME]
    lock = check_public(lock_raw, args.public_lock_sha256, pub)
    out.mkdir(mode=0o700, exist_ok=False)
    put(out/"formal-lock.json", line({
        "schema":"W-DOCX-formal-execution-lock/1",
        "driver":seal(driver), "public_lock":seal(lock_raw),
        "sources":{k:seal(raw) for k,raw in by_key.items()},
        "runtime":{"python":sys.version,"executable":sys.executable,
                   "executable_sha256":runtime_sha},
        "execution":"24 fresh processes; arm-major B1,B2,C; T01..T08 ordered; no retry",
        "public_projection_manifest_sha256":lock["projection_manifest_sha256"],
        "public_projection_ready_sha256":lock["projection_ready_sha256"],
        "expected_counts":{"processes":24,"headers":24,"appends":156,"queries":108,
                           "replies":264},
        "claim_boundary":"descriptive bytes and counts only; no performance claim",
        "supervisory_timeout_seconds":120
    }))
    put(out/"public-lock.copy.json", lock_raw)
    flushdir(out)
    completed = []
    try:
        for arm in ARMS:
            for block in BLOCKS:
                keys = ("C","CA") if arm=="C" else (arm,)
                raw = pub[block+".projection.jsonl"]
                packet = line({"arm":arm, "source":{k:b64(by_key[k]) for k in keys},
                               "block_b64":b64(raw),"block_sha256":sha(raw)})
                d = out/(arm+"-"+block)
                d.mkdir(mode=0o700)
                put(d/"input.raw", raw)
                # Exact process transport separately retained: packet is what
                # the OS worker receives on stdin, not the semantic block.
                put(d/"stdin-packet.raw", packet)
                put(d/"input-pin.json", line({"block":block,"arm":arm,
                    "input":seal(raw),"stdin_packet":seal(packet),
                    "sources":{k:seal(by_key[k]) for k in keys}}))
                flushdir(d)
                # One fresh process, isolated Python, empty temporary cwd/HOME.
                # External launcher must additionally enforce no network and
                # no access to oracle/private/effect directories. No timers.
                result = None
                try:
                    with tempfile.TemporaryDirectory(prefix="w-docx-worker-") as tmp:
                        env = {"HOME":tmp,"TMPDIR":tmp,"LANG":"C","LC_ALL":"C"}
                        # Execute the independently pinned driver bytes, not a mutable path.
                        require(sha(Path(sys.executable).read_bytes())==runtime_sha,"RUNTIME_CHANGED")
                        result = subprocess.run([sys.executable,"-I","-B","-S","-c",driver.decode("ascii"),"--worker"],
                            input=packet, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                            cwd=tmp, env=env, check=False, timeout=120)
                except Exception as exc:
                    # Pre-result launch/runtime failures do not imply empty
                    # streams. Record exact available bytes only. Timeout
                    # may expose partial output; None means unavailable.
                    if isinstance(exc, subprocess.TimeoutExpired):
                        kind = "SUPERVISORY_TIMEOUT"
                        actual_out, actual_err = exc.stdout, exc.stderr
                        actual_exit = None
                    elif result is None:
                        kind = "ACTUAL_LAUNCH_FAILURE"
                        actual_out = actual_err = actual_exit = None
                    else:
                        # E.g. task teardown failed after subprocess returned.
                        # Retain actual returned bytes, but stop under this lock.
                        kind = "POST_RESULT_SUPERVISORY_FAILURE"
                        actual_out, actual_err = result.stdout, result.stderr
                        actual_exit = result.returncode
                    if actual_out is not None:
                        put(d/"stdout.raw", actual_out)
                    if actual_err is not None:
                        put(d/"stderr.raw", actual_err)
                    put(d/"actual.json", line({"arm":arm,"block":block,"input":seal(raw),
                        "stdin_packet":seal(packet),"exit_code":actual_exit,
                        "failure":{"kind":kind,"actual_error_type":type(exc).__name__,
                                   "actual_error":str(exc)},
                        "stdout":None if actual_out is None else seal(actual_out),
                        "stderr":None if actual_err is None else seal(actual_err),
                        "actual_reply_rows":None}))
                    flushdir(d)
                    raise Halt(kind+":"+arm+":"+block) from exc
                # Exact raw streams retained before interpreting anything.
                put(d/"stdout.raw", result.stdout)
                put(d/"stderr.raw", result.stderr)
                rec = {"arm":arm,"block":block,"input":seal(raw),"stdin_packet":seal(packet),
                    "exit_code":result.returncode, "stdout":seal(result.stdout),
                    "stderr":seal(result.stderr), "actual_reply_rows":None,
                    "failure":None}
                try:
                    if result.returncode!=0:
                        rec["failure"]={"kind":"NONZERO_WORKER_EXIT","artifacts":
                            extract_stop(d,result.stderr,raw) if result.stderr else {}}
                        raise Halt("WORKER_STOP:"+arm+":"+block)
                    require(not result.stderr, "UNEXPECTED_WORKER_STDERR")
                    rec["actual_reply_rows"] = validate_replies(result.stdout)
                except Exception as e:
                    if rec["failure"] is None:
                        rec["failure"]={"kind":type(e).__name__,"message":str(e)}
                    put(d/"actual.json", line(rec))
                    flushdir(d)
                    raise
                put(d/"actual.json", line(rec))
                flushdir(d)
                completed.append(rec)
        require(len(completed)==24 and sum(r["actual_reply_rows"] for r in completed)==264,
                "ACTUAL_TOTALS")
        totals = {a:{"blocks":sum(r["arm"]==a for r in completed),
                     "actual_replies":sum(r["actual_reply_rows"] for r in completed if r["arm"]==a),
                     "input_appends":52,"input_queries":36} for a in ARMS}
        require(all(t["blocks"]==8 and t["actual_replies"]==88 for t in totals.values()),
                "ARM_TOTALS")
        manifest = line({"schema":"W-DOCX-formal-actual-manifest/1","records":completed,
                         "totals":totals,"processes":24,"actual_replies":264,
                         "actual_query_inputs":108,"actual_append_inputs":156,
                         "semantic_adjudication":"NOT_PERFORMED"})
        put(out/"actual-manifest.json", manifest)
        put(out/"formal-ready.json", line({"actual_manifest":seal(manifest),
                                          "semantic_adjudication":"NOT_PERFORMED"}))
        flushdir(out)
        return 0
    except Exception as e:
        put(out/"formal-stop.json", line({"schema":"W-DOCX-formal-stop/1",
            "error_type":type(e).__name__,"error":str(e),
            "completed_blocks":completed,"completed_block_count":len(completed),
            "missing_or_later_output":"NOT_EXECUTED_OR_NOT_AVAILABLE; NO LABELS",
            "semantic_adjudication":"NOT_PERFORMED","retry":"FORBIDDEN_UNDER_THIS_LOCK"}))
        flushdir(out)
        return 21

if __name__ == "__main__":
    if sys.argv[1:] == ["--worker"]:
        raise SystemExit(worker())
    raise SystemExit(main(sys.argv[1:]))
