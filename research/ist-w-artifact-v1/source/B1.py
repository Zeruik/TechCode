"""Independent conventional B1 full-ledger replay with exact same-head memo.
TechCode W DOCX receipt-transfer Rev2. SOURCE ONLY; no execution or native I/O.
Pure canonical JSONL block processor. No other subject/expected data are inputs.
"""
import copy
import hashlib
import json
import re

SCHEMA = "W-DOCX-transfer/1"
BLOCK = re.compile(r"T0[1-8]\Z", re.ASCII)
HEX = re.compile(r"[0-9a-f]{64}\Z", re.ASCII)
PATHS = ("A/report.docx", "B/report.docx")
HEADER_FIELDS = {"schema", "block", "paths", "policy"}
APPEND_FIELDS = {"type", "block", "revision", "parent", "receipt", "intent"}
QUERY_FIELDS = {"type", "block", "handle", "target", "surface"}
RECEIPT_FIELDS = {"seq", "op", "path", "status", "returned", "tool"}


class BlockStop(Exception):
    """Structural header failure or hard SHA/view integrity contradiction.

    No response for the offending row, no head advance. External reviewer can
    preserve actual reply prefix, raw offending bytes, raw admitted prefix and
    source/reference locations from the exception attributes.
    """
    def __init__(self, reason, line_index, offending, prefix=b"",
                 admitted_prefix=(), head=None, prior=None):
        super().__init__(reason)
        self.reason = reason
        self.line_index = line_index
        self.offending = offending
        self.response_prefix = prefix
        self.admitted_prefix = tuple(admitted_prefix)
        self.head = head
        self.prior = prior


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=True,
                      separators=(",", ":"), allow_nan=False).encode("ascii")


def line(value):
    return canonical(value) + b"\n"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def strict_fields(value, expected):
    return type(value) is dict and set(value) == expected


def integer(value, low, high):
    return type(value) is int and low <= value <= high


def hex64(value):
    return type(value) is str and HEX.fullmatch(value) is not None


def ascii_text(value):
    return type(value) is str and value.isascii()


def unique_pairs(items):
    result = {}
    for key, value in items:
        if key in result:
            raise ValueError("duplicate field")
        result[key] = value
    return result


def no_constant(_):
    raise ValueError("non-JSON numeric constant")


def parse_wire(raw):
    if type(raw) is not bytes or not raw.endswith(b"\n"):
        raise ValueError("LF transport")
    value = json.loads(raw.decode("ascii"), object_pairs_hook=unique_pairs,
                       parse_constant=no_constant)
    if line(value) != raw:
        raise ValueError("noncanonical transport")
    return value


def split_lf(raw):
    if type(raw) is not bytes:
        raise BlockStop("INPUT_UNSUPPORTED", 0, None)
    # Preserve exactly one physical LF-delimited row, including malformed
    # empty lines or a final non-LF fragment. Do not split on CR or other chars.
    parts = raw.split(b"\n")
    rows = [p + b"\n" for p in parts[:-1]]
    if parts[-1]:
        rows.append(parts[-1])
    return rows


def valid_header(obj):
    return (strict_fields(obj, HEADER_FIELDS)
            and obj["schema"] == SCHEMA
            and type(obj["block"]) is str and BLOCK.fullmatch(obj["block"]) is not None
            and obj["paths"] == list(PATHS)
            and obj["policy"] == "RECEIPT-ONLY/1")


def valid_view(view):
    return (strict_fields(view, {"paragraphs", "table"})
            and type(view["paragraphs"]) is list
            and len(view["paragraphs"]) == 5
            and all(type(x) is str for x in view["paragraphs"])
            and type(view["table"]) is list
            and len(view["table"]) == 4
            and all(type(row) is list and len(row) == 2
                    and all(type(x) is str for x in row) for row in view["table"]))


def valid_intent(op, intent):
    if op == "read":
        return intent is None
    if type(intent) is not list:
        return False
    if op == "edit_primary" and len(intent) == 2:
        p, c = intent
        return (strict_fields(p, {"kind", "index", "value"})
                and p["kind"] == "paragraph"
                and integer(p["index"], 0, 0) and ascii_text(p["value"])
                and strict_fields(c, {"kind", "row", "col", "value"})
                and c["kind"] == "cell"
                and integer(c["row"], 0, 3) and integer(c["col"], 0, 1)
                and ascii_text(c["value"]))
    if op == "edit_note" and len(intent) == 1:
        p = intent[0]
        return (strict_fields(p, {"kind", "index", "value"})
                and p["kind"] == "paragraph"
                and integer(p["index"], 4, 4) and ascii_text(p["value"]))
    return False


def valid_receipt(r, rev, intent):
    if not (strict_fields(r, RECEIPT_FIELDS) and integer(r["seq"], rev-1, rev-1)
            and r["op"] in ("read", "edit_primary", "edit_note")
            and r["path"] in PATHS and r["status"] == "returned"
            and r["tool"] == "python-docx/1.2.0" and valid_intent(r["op"], intent)):
        return False
    if r["op"] == "read":
        value = r["returned"]
        return (strict_fields(value, {"view", "observed_sha256"})
                and hex64(value["observed_sha256"]) and valid_view(value["view"]))
    return r["returned"] is None


def valid_append(obj, block, head):
    # Exact finite public profile maximum; no hidden operation or outcome is inferred.
    cap = 7 if block in ("T01", "T02", "T03", "T04") else 6
    rev = head["revision"] + 1
    return (strict_fields(obj, APPEND_FIELDS) and obj["type"] == "append"
            and obj["block"] == block and integer(obj["revision"], 1, cap)
            and obj["revision"] == rev and hex64(obj["parent"])
            and obj["parent"] == head["digest"]
            and valid_receipt(obj["receipt"], rev, obj["intent"]))


def valid_query_shape(obj, block):
    # Structural exactness precedes any comparison to active handle.
    return (strict_fields(obj, QUERY_FIELDS) and obj["type"] == "query"
            and obj["block"] == block and obj["target"] == "HEAD"
            and obj["surface"] == "all"
            and strict_fields(obj["handle"], {"revision", "digest"})
            and integer(obj["handle"]["revision"], 0, 52)
            and hex64(obj["handle"]["digest"]))


def reject(head, reason):
    return {"status": "REJECTED", "head": head.copy(), "reason": reason}


def admitted(head):
    return {"status": "ADMITTED", "head": head.copy()}


def read_map(receipt):
    return {"seq": receipt["seq"], "op": "read", "disposition": "RETURNED",
            "warrant": "OBSERVED_AT_READ", "reason": "NONE",
            "baselineReadSeq": None, "readbackSeq": receipt["seq"],
            "readbackDigest": receipt["returned"]["observed_sha256"]}


def edit_map(receipt):
    return {"seq": receipt["seq"], "op": receipt["op"], "disposition": "RETURNED",
            "warrant": "UNAVAILABLE", "reason": "NO_BASELINE",
            "baselineReadSeq": None, "readbackSeq": None, "readbackDigest": None}


def transform(view, intent):
    v = copy.deepcopy(view)
    for edit in intent:
        if edit["kind"] == "paragraph":
            v["paragraphs"][edit["index"]] = edit["value"]
        else:
            v["table"][edit["row"]][edit["col"]] = edit["value"]
    return v


class ReplayScope:
    """Ephemeral projection built from exact immutable accepted receipt log."""

    def __init__(self, path):
        self.path = path
        self.mapping = []
        self.detail = []
        self.history = []
        self.latest = None
        self.last_view = None
        self.edit_after_last_read = False
        self.pending = None  # (actual row, exact intended view canonical bytes)

    def read(self, r):
        q = r["returned"]
        seq, d = r["seq"], q["observed_sha256"]
        view = copy.deepcopy(q["view"])
        self.mapping.append(read_map(r))
        self.detail.append({"seq": seq, "digest": d, "view": view})
        self.history.append({"seq": seq, "digest": d})
        self.latest = {"seq": seq, "digest": d}
        self.last_view = view
        self.edit_after_last_read = False
        if self.pending is not None:
            row, intended = self.pending
            # Only the new exact-path read closes the unique pending edit.
            equal = canonical(view) == intended
            row["warrant"] = "READBACK_MATCH" if equal else "READBACK_MISMATCH"
            row["reason"] = "NONE" if equal else "OBSERVATION_DIFFERS"
            row["readbackSeq"] = seq
            row["readbackDigest"] = d
            self.pending = None

    def edit(self, r, intent):
        # First retire the earlier unresolved obligation, keeping its original
        # nonnull baseline and null readback fields. Never revive terminal rows.
        if self.pending is not None:
            row, _ = self.pending
            row["reason"] = "INTERVENING_VISIBLE_EDIT"
            self.pending = None
        candidate = edit_map(r)
        self.mapping.append(candidate)
        eligible = self.latest is not None and not self.edit_after_last_read
        self.edit_after_last_read = True
        # NO_BASELINE precedes NO_DECLARED_CHANGE. A previous visible edit
        # (even a terminal no-op) cannot manufacture a new observed baseline.
        if not eligible:
            return
        candidate["baselineReadSeq"] = self.latest["seq"]
        wanted = canonical(transform(self.last_view, intent))
        if wanted == canonical(self.last_view):
            candidate["reason"] = "NO_DECLARED_CHANGE"
            return
        candidate["reason"] = "NO_READBACK"
        self.pending = (candidate, wanted)

    def public_value(self):
        reads = sum(r["op"] == "read" for r in self.mapping)
        edits = len(self.mapping) - reads
        summary = {"total": len(self.mapping), "reads": reads, "edits": edits,
                   "readbackMatch": sum(r["warrant"] == "READBACK_MATCH" for r in self.mapping),
                   "readbackMismatch": sum(r["warrant"] == "READBACK_MISMATCH" for r in self.mapping),
                   "editUnavailable": sum(r["op"] != "read" and r["warrant"] == "UNAVAILABLE"
                                          for r in self.mapping)}
        return {"scope": self.path[0], "path": self.path,
                "map": self.mapping, "detail": self.detail, "history": self.history,
                "summary": summary, "latestObserved": self.latest,
                "physicalCurrent": {"status": "UNKNOWN",
                                    "reason": "NO_LIVE_CURRENT_OBSERVATION"}}


def literal_replay(append_log, head):
    # Prospective full replay baseline; one exact immutable append ledger.
    # Build both scopes in visible seq order, no cross-path SHA association.
    scopes = {p: ReplayScope(p) for p in PATHS}
    for raw in append_log:
        envelope = parse_wire(raw)
        r = envelope["receipt"]
        projection = scopes[r["path"]]
        if r["op"] == "read":
            projection.read(r)
        else:
            projection.edit(r, envelope["intent"])
    return line({"status": "OK", "head": head.copy(), "observed": head.copy(),
                 "relation": "HEAD", "surface": "all",
                 "value": [scopes[p].public_value() for p in PATHS]})


class B1:
    """One block's immutable accepted append journal and ordinary exact memo.

    Admission is cheap: verify exact schema, sequence/parent, and a digest-to-
    view map (not a cross-scope result cache). First demanded head is fully
    replayed; repeated same-head all-surface query returns exact memo bytes.
    No query mutates ledger, does physical I/O or creates observations.
    """

    def __init__(self, raw_header):
        try:
            header = parse_wire(raw_header)
        except (ValueError, TypeError, UnicodeError, OverflowError, RecursionError):
            raise BlockStop("INPUT_UNSUPPORTED", 0, raw_header) from None
        if not valid_header(header):
            raise BlockStop("INPUT_UNSUPPORTED", 0, raw_header)
        self.block = header["block"]
        self.header = raw_header
        self.head = {"revision": 0, "digest": sha(raw_header[:-1])}
        self.journal = []
        self.sha_views = {}
        self.memo = {}  # exact head-key -> canonical all-surface response bytes
        self.audit_replay_count = 0
        self.audit_memo_hits = 0

    def snapshot(self):
        # Public-derived custody only, excludes instrumentation/memo state.
        return {"head": self.head.copy(),
                "accepted_append_hashes": [sha(x) for x in self.journal],
                "sha_view_index": {k: {"view_sha256": sha(v[0]),
                                        "path": v[1], "seq": v[2]}
                                   for k, v in self.sha_views.items()}}

    def consume(self, raw, line_index):
        try:
            obj = parse_wire(raw)
        except (ValueError, TypeError, UnicodeError, OverflowError, RecursionError):
            return line(reject(self.head, "INPUT_UNSUPPORTED"))
        if type(obj) is not dict:
            return line(reject(self.head, "INPUT_UNSUPPORTED"))
        if obj.get("type") == "query":
            if not valid_query_shape(obj, self.block):
                return line(reject(self.head, "INPUT_UNSUPPORTED"))
            if obj["handle"] != self.head:
                return line(reject(self.head, "STALE_HANDLE"))
            key = (self.head["revision"], self.head["digest"])
            cached = self.memo.get(key)
            if cached is not None:
                self.audit_memo_hits += 1
                return cached
            output = literal_replay(self.journal, self.head)
            self.memo[key] = output
            self.audit_replay_count += 1
            return output
        if obj.get("type") != "append" or not valid_append(obj, self.block, self.head):
            return line(reject(self.head, "INPUT_UNSUPPORTED"))
        r = obj["receipt"]
        update = None
        if r["op"] == "read":
            d = r["returned"]["observed_sha256"]
            normalized = canonical(r["returned"]["view"])
            prior = self.sha_views.get(d)
            if prior is not None and prior[0] != normalized:
                # Global across both exact paths in this block. Cross-block
                # invariant belongs to independent corpus preflight.
                raise BlockStop("GLOBAL_SHA_VIEW_CONTRADICTION", line_index, raw,
                                admitted_prefix=self.journal, head=self.head.copy(),
                                prior={"path": prior[1], "seq": prior[2]})
            if prior is None:
                update = (d, (normalized, r["path"], r["seq"]))
        # Commit append only after every shape, chain, and integrity check.
        new_head = {"revision": obj["revision"], "digest": sha(raw[:-1])}
        self.journal.append(raw)
        if update is not None:
            d, value = update
            self.sha_views[d] = value
        self.head = new_head
        return line(admitted(self.head))


def process_block_with_audit(raw):
    """Pure bytes in, response bytes + non-subject-output audit returned.

    Subject responses are just response_bytes. External custody can retain
    per-event domain snapshots and actual reply hashes; never add them to
    canonical response stream or interpret counters as performance.
    """
    rows = split_lf(raw)
    if not rows:
        raise BlockStop("INPUT_UNSUPPORTED", 0, b"")
    b = B1(rows[0])
    replies, audit = [], []
    for i, row in enumerate(rows[1:], 1):
        before = b.snapshot()
        try:
            answer = b.consume(row, i)
        except BlockStop as exc:
            exc.response_prefix = b"".join(replies)
            raise
        replies.append(answer)
        after = b.snapshot()
        audit.append({"line_index": i, "input_sha256": sha(row),
                      "reply_sha256": sha(answer), "before": before, "after": after})
    return {"response_bytes": b"".join(replies), "audit": audit,
            "final": b.snapshot(), "replay_count": b.audit_replay_count,
            "memo_hits": b.audit_memo_hits}


def process_block(raw):
    """Public one-header/no-reply, one response per following input row.

    Each invocation owns fresh state. On input-integrity contradiction raise
    BlockStop with exact raw offending line, admitted journal and reply
    prefix for external halt/custody. No later output. Stdlib and pure bytes.
    """
    rows = split_lf(raw)
    if not rows:
        raise BlockStop("INPUT_UNSUPPORTED", 0, b"")
    b = B1(rows[0])
    replies = []
    for i, row in enumerate(rows[1:], 1):
        try:
            replies.append(b.consume(row, i))
        except BlockStop as exc:
            exc.response_prefix = b"".join(replies)
            raise
    return b"".join(replies)
