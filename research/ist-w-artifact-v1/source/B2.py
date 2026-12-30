"""W DOCX direct B2 conventional per-path dependency index, source-only.
Pure in-memory public receipt service. No expected/effect/native/file access.
"""
import copy
import hashlib
import json

SCHEMA = "W-DOCX-transfer/1"
POLICY = "RECEIPT-ONLY/1"
BLOCKS = tuple("T%02d" % n for n in range(1, 9))
PATHS = ("A/report.docx", "B/report.docx")
OPS = ("read", "edit_primary", "edit_note")
UNSUPPORTED = "INPUT_UNSUPPORTED"


def canonical(v):
    return json.dumps(v, ensure_ascii=True, sort_keys=True, separators=(",", ":"),
                      allow_nan=False).encode("ascii")


def framed(v):
    return canonical(v) + b"\n"


def digest(v):
    return hashlib.sha256(canonical(v)).hexdigest()


def fields(x, keys):
    return type(x) is dict and set(x) == set(keys)


def int_in(x, lo, hi):
    return type(x) is int and lo <= x <= hi


def hexdigest(x):
    return (type(x) is str and len(x) == 64
            and all(c in "0123456789abcdef" for c in x))


def string(x):
    return type(x) is str


def ascii_text(x):
    return string(x) and x.isascii()


def unique_pairs(pairs):
    out = {}
    for k, v in pairs:
        if k in out:
            raise ValueError("duplicate JSON key")
        out[k] = v
    return out


def noninteger(_):
    raise ValueError("noninteger JSON number")


def parse_frame(raw):
    if type(raw) is not bytes or not raw.endswith(b"\n"):
        raise ValueError("missing LF")
    if b"\r" in raw:
        raise ValueError("CR framing")
    obj = json.loads(raw[:-1].decode("ascii"), object_pairs_hook=unique_pairs,
                     parse_constant=noninteger, parse_float=noninteger)
    if framed(obj) != raw:
        raise ValueError("noncanonical input")
    return obj


def header_ok(h):
    return (fields(h, ("schema", "block", "paths", "policy"))
            and h["schema"] == SCHEMA and h["block"] in BLOCKS
            and h["paths"] == list(PATHS) and h["policy"] == POLICY)


def valid_view(v):
    return (fields(v, ("paragraphs", "table"))
            and type(v["paragraphs"]) is list and len(v["paragraphs"]) == 5
            and all(string(x) for x in v["paragraphs"])
            and type(v["table"]) is list and len(v["table"]) == 4
            and all(type(row) is list and len(row) == 2 and
                    all(string(x) for x in row) for row in v["table"]))


def intent_ok(op, slots):
    if op == "read":
        return slots is None
    if type(slots) is not list:
        return False
    if op == "edit_note":
        if len(slots) != 1:
            return False
        p = slots[0]
        return (fields(p, ("kind", "index", "value"))
                and p["kind"] == "paragraph" and int_in(p["index"], 4, 4)
                and ascii_text(p["value"]))
    if op == "edit_primary":
        if len(slots) != 2:
            return False
        p, c = slots
        return (fields(p, ("kind", "index", "value"))
                and p["kind"] == "paragraph" and int_in(p["index"], 0, 0)
                and ascii_text(p["value"])
                and fields(c, ("kind", "row", "col", "value"))
                and c["kind"] == "cell" and int_in(c["row"], 0, 3)
                and int_in(c["col"], 0, 1) and ascii_text(c["value"]))
    return False


def valid_receipt(r, seq, intent):
    if not (fields(r, ("seq", "op", "path", "status", "returned", "tool"))
            and int_in(r["seq"], seq, seq) and r["op"] in OPS
            and r["path"] in PATHS and r["status"] == "returned"
            and r["tool"] == "python-docx/1.2.0"
            and intent_ok(r["op"], intent)):
        return False
    v = r["returned"]
    if r["op"] == "read":
        return (fields(v, ("view", "observed_sha256"))
                and hexdigest(v["observed_sha256"]) and valid_view(v["view"]))
    return v is None


def query_ok(q, block):
    # Shape and matching profile checked before looking at head or view.
    if not (fields(q, ("type", "block", "handle", "target", "surface"))
            and q["type"] == "query" and q["block"] == block
            and q["target"] == "HEAD" and q["surface"] == "all"):
        return False
    h = q["handle"]
    return (fields(h, ("revision", "digest")) and int_in(h["revision"], 0, 52)
            and hexdigest(h["digest"]))


class InputStop(Exception):
    """External controller records exact failed input and completed response prefix."""
    def __init__(self, reason, line_number, offending_raw, head=None, prior=None,
                 processed_prefix=b"", accepted_append_prefix=b"", response_prefix=b""):
        super().__init__(reason)
        self.reason = reason
        self.line_number = line_number
        self.offending_raw = offending_raw
        self.head = head
        self.prior = prior
        self.processed_prefix = processed_prefix
        self.accepted_append_prefix = accepted_append_prefix
        self.response_prefix = response_prefix


def op_row(seq, op, warrant, reason, baseline=None, readback=None, observed=None):
    return dict(seq=seq, op=op, disposition="RETURNED", warrant=warrant, reason=reason,
                baselineReadSeq=baseline, readbackSeq=readback, readbackDigest=observed)


class PathIndex:
    """Conventional incremental index; only affected path invalidates materialization."""
    __slots__ = ("path", "operation_rows", "detail", "history", "summary",
                 "latest", "last_edit", "pending", "version", "memo_version", "memo_bytes")

    def __init__(self, path):
        self.path = path
        self.operation_rows = []
        self.detail = []
        self.history = []
        self.summary = dict(total=0, reads=0, edits=0, readbackMatch=0,
                            readbackMismatch=0, editUnavailable=0)
        self.latest = None
        self.last_edit = None
        # Pending index holds exact row reference and intended view bytes.
        # Neither terminal row nor retained read observation is recomputed.
        self.pending = None
        self.version = 0
        self.memo_version = -1
        self.memo_bytes = None

    def append_read(self, seq, observed, view_bytes):
        v = observed["view"]
        d = observed["observed_sha256"]
        row = op_row(seq, "read", "OBSERVED_AT_READ", "NONE", readback=seq, observed=d)
        obs = dict(seq=seq, digest=d, view=v)
        self.operation_rows.append(row)
        self.detail.append(obs)
        self.history.append(dict(seq=seq, digest=d))
        self.latest = obs
        self.summary["total"] += 1
        self.summary["reads"] += 1
        if self.pending is not None:
            prev, target = self.pending
            # The global SHA/view consistency gate already admitted this read.
            if view_bytes == target:
                prev["warrant"] = "READBACK_MATCH"
                prev["reason"] = "NONE"
                self.summary["readbackMatch"] += 1
            else:
                prev["warrant"] = "READBACK_MISMATCH"
                prev["reason"] = "OBSERVATION_DIFFERS"
                self.summary["readbackMismatch"] += 1
            prev["readbackSeq"] = seq
            prev["readbackDigest"] = d
            self.summary["editUnavailable"] -= 1
            self.pending = None
        self.version += 1

    def append_edit(self, seq, op, intent):
        if self.pending is not None:
            preceding, _ = self.pending
            preceding["reason"] = "INTERVENING_VISIBLE_EDIT"
            self.pending = None
        valid = (self.latest is not None and
                 (self.last_edit is None or self.last_edit < self.latest["seq"]))
        new_pending = None
        if not valid:
            row = op_row(seq, op, "UNAVAILABLE", "NO_BASELINE")
        else:
            # Direct dependency: compare only declared fields with indexed
            # last read. A changed edit snapshots one full target view once.
            baseline = self.latest["view"]
            changed = False
            for slot in intent:
                old = (baseline["paragraphs"][slot["index"]]
                       if slot["kind"] == "paragraph" else
                       baseline["table"][slot["row"]][slot["col"]])
                if old != slot["value"]:
                    changed = True
            if not changed:
                row = op_row(seq, op, "UNAVAILABLE", "NO_DECLARED_CHANGE",
                             baseline=self.latest["seq"])
            else:
                target = copy.deepcopy(baseline)
                for slot in intent:
                    if slot["kind"] == "paragraph":
                        target["paragraphs"][slot["index"]] = slot["value"]
                    else:
                        target["table"][slot["row"]][slot["col"]] = slot["value"]
                row = op_row(seq, op, "UNAVAILABLE", "NO_READBACK",
                             baseline=self.latest["seq"])
                new_pending = (row, canonical(target))
        self.operation_rows.append(row)
        self.pending = new_pending
        self.last_edit = seq
        self.summary["total"] += 1
        self.summary["edits"] += 1
        self.summary["editUnavailable"] += 1
        self.version += 1

    def materialize(self):
        if self.memo_version != self.version:
            latest = (None if self.latest is None else
                      dict(seq=self.latest["seq"], digest=self.latest["digest"]))
            scope = dict(scope=self.path[0], path=self.path, map=self.operation_rows,
                         detail=self.detail, history=self.history, summary=self.summary,
                         latestObserved=latest,
                         physicalCurrent=dict(status="UNKNOWN",
                                              reason="NO_LIVE_CURRENT_OBSERVATION"))
            self.memo_bytes = canonical(scope)
            self.memo_version = self.version
        return self.memo_bytes


class Ledger:
    __slots__ = ("block", "revision", "head_digest", "paths", "seen_sha", "memo")

    def __init__(self, header):
        self.block = header["block"]
        self.revision = 0
        self.head_digest = digest(header)
        self.paths = {path: PathIndex(path) for path in PATHS}
        # Global across paths, not a path association or merge operation.
        self.seen_sha = {}
        self.memo = None

    def head(self):
        return dict(revision=self.revision, digest=self.head_digest)

    def reject(self, reason):
        return framed(dict(status="REJECTED", head=self.head(), reason=reason))

    def append_ok(self, x):
        # Finite public block profile. The accepted revision and receipt seq
        # must be strictly consecutive; invalid parent has no state effect.
        limit = 7 if self.block in BLOCKS[:4] else 6
        n = self.revision + 1
        return (fields(x, ("type", "block", "revision", "parent", "receipt", "intent"))
                and x["type"] == "append" and x["block"] == self.block
                and n <= limit and int_in(x["revision"], n, n)
                and hexdigest(x["parent"]) and x["parent"] == self.head_digest
                and valid_receipt(x["receipt"], n - 1, x["intent"]))

    def append(self, x, raw, line_number):
        if not self.append_ok(x):
            return self.reject(UNSUPPORTED), False
        r = x["receipt"]
        path = r["path"]
        if r["op"] == "read":
            val = r["returned"]
            d = val["observed_sha256"]
            v = canonical(val["view"])
            prior = self.seen_sha.get(d)
            if prior is not None and v != prior[0]:
                # Hard integrity STOP before any head, index, summary or memo change.
                raise InputStop("GLOBAL_SHA_VIEW_CONTRADICTION", line_number, raw,
                                head=self.head(),
                                prior=dict(path=prior[1], seq=prior[2]))
            if prior is None:
                self.seen_sha[d] = (v, path, r["seq"])
            self.paths[path].append_read(r["seq"], val, v)
        else:
            self.paths[path].append_edit(r["seq"], r["op"], x["intent"])
        self.revision = x["revision"]
        # The admitted input is the exact canonical envelope, no LF.
        self.head_digest = hashlib.sha256(raw[:-1]).hexdigest()
        self.memo = None
        return framed(dict(status="ADMITTED", head=self.head())), True

    def query(self, q):
        if not query_ok(q, self.block):
            return self.reject(UNSUPPORTED)
        if q["handle"] != self.head():
            return self.reject("STALE_HANDLE")
        if self.memo is None:
            # Ordered exact scope fragments already canonical; only changed
            # scopes materialize. "value" is the final sorted top-level key.
            body = dict(status="OK", head=self.head(), observed=self.head(),
                        relation="HEAD", surface="all")
            self.memo = (canonical(body)[:-1] + b',"value":['
                         + b",".join(self.paths[p].materialize() for p in PATHS)
                         + b"]}\n")
        return self.memo


def run_block(public_jsonl_bytes):
    """One new independent ledger. Return exact canonical response JSONL bytes.

    Header has no reply. Malformed later frames get typed unchanged-head refusal.
    A hard SHA/view contradiction raises InputStop, with raw offending frame,
    processed input/accepted append/response prefixes and unchanged head.
    No files, output side effects, expected truth, cross-block cache or execution.
    """
    if type(public_jsonl_bytes) is not bytes:
        raise TypeError("public_jsonl_bytes must be bytes")
    # Only LF terminates a frame; an unterminated final non-header frame is
    # a malformed outer request (not accidentally normalized or discarded).
    parts = public_jsonl_bytes.split(b"\n")
    rows = [x + b"\n" for x in parts[:-1]]
    if parts[-1]:
        rows.append(parts[-1])
    if not rows:
        raise InputStop("HEADER_UNSUPPORTED", 1, b"")
    try:
        header = parse_frame(rows[0])
        if not header_ok(header):
            raise ValueError("unsupported header")
    except (ValueError, TypeError, UnicodeError, OverflowError, RecursionError):
        raise InputStop("HEADER_UNSUPPORTED", 1, rows[0]) from None
    ledger = Ledger(header)
    responses = []
    consumed = [rows[0]]
    admitted = []
    for number, raw in enumerate(rows[1:], 2):
        try:
            request = parse_frame(raw)
        except (ValueError, TypeError, UnicodeError, OverflowError, RecursionError):
            responses.append(ledger.reject(UNSUPPORTED))
        else:
            try:
                if type(request) is dict and request.get("type") == "append":
                    reply, accepted = ledger.append(request, raw, number)
                    responses.append(reply)
                    if accepted:
                        admitted.append(raw)
                elif type(request) is dict and request.get("type") == "query":
                    responses.append(ledger.query(request))
                else:
                    responses.append(ledger.reject(UNSUPPORTED))
            except InputStop as stop:
                stop.processed_prefix = b"".join(consumed)
                stop.accepted_append_prefix = b"".join(admitted)
                stop.response_prefix = b"".join(responses)
                raise
        consumed.append(raw)
    return b"".join(responses)
