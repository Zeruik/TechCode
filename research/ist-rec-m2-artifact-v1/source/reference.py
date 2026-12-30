# Prospective source-only independent B1/B2 reference, REC M2 RevB.
# No execution, expected outputs, source trial or generator knowledge.
# Standard library only. Driver supplies raw header and then one byte line per command.
import json
import hashlib
from collections import Counter
from dataclasses import dataclass

EXPOSED = frozenset((0, 16, 17, 21, 22, 32, 128))
SCOPES = ("A", "B")
SURFACES = ("map", "summary", "detail", "obligations")
LIFECYCLES = ("returned", "error", "cancelled", "recovery_unknown")
DATA_NAMES = {"map": "rows", "summary": "summary", "detail": "proofRows",
              "obligations": "obligationRows"}
COUNT_KEYS = ("total", "returned", "verified", "changed", "neutral", "unsettled")

class Refuse(Exception):
    pass

def need(condition, reason="INPUT_UNSUPPORTED"):
    if not condition:
        raise Refuse(reason)

def exact(obj, keys):
    return type(obj) is dict and set(obj) == set(keys)

def integer(obj, low=0):
    return type(obj) is int and low <= obj <= 2147483647

def ascii_string(obj):
    return type(obj) is str and all(32 <= ord(c) <= 126 for c in obj)

def digest_str(obj):
    return type(obj) is str and len(obj) == 64 and all(c in "0123456789abcdef" for c in obj)

def handle_ok(obj):
    return exact(obj, ("revision", "digest")) and integer(obj["revision"]) and digest_str(obj["digest"])

def pair(obj):
    return (obj["revision"], obj["digest"])

def handle(p):
    return {"revision": p[0], "digest": p[1]}

def strict_tree(x):
    if x is None or type(x) is bool:
        return True
    if type(x) is int:
        return integer(x)
    if type(x) is str:
        return ascii_string(x)
    if type(x) is list:
        return all(strict_tree(y) for y in x)
    if type(x) is dict:
        return all(ascii_string(k) and strict_tree(v) for k, v in x.items())
    return False

def nonfinite(_):
    raise ValueError("nonfinite")

def unique_pairs(items):
    obj = {}
    for k, v in items:
        if k in obj:
            raise ValueError("duplicate")
        obj[k] = v
    return obj

class Meter:
    # Each invocation is at the actual work site. Driver uses snapshot deltas per command.
    def __init__(self):
        self.phase = "setup"
        self.n = Counter()

    def inc(self, name, amount=1):
        self.n[(self.phase, name)] += amount

    def dump(self, obj, role):
        b = json.dumps(obj, ensure_ascii=True, separators=(",", ":"), sort_keys=True,
                       allow_nan=False).encode("ascii")
        self.inc(role + ".serialize.calls")
        self.inc(role + ".serialize.bytes", len(b))
        return b

    def decode(self, b, role, allow_scheduled_syntax=False):
        self.inc(role + ".parse.calls")
        self.inc(role + ".parse.bytes", len(b))
        try:
            obj = json.loads(b.decode("ascii"), object_pairs_hook=unique_pairs,
                             parse_constant=nonfinite)
        except (ValueError, UnicodeError, RecursionError):
            if allow_scheduled_syntax and b == b"{":
                raise Refuse("INVALID_JSON")
            raise Refuse("INPUT_UNSUPPORTED")
        try:
            need(strict_tree(obj))
        except RecursionError:
            raise Refuse("INPUT_UNSUPPORTED")
        need(self.dump(obj, role + ".canonical_check") == b)
        return obj

    def sha(self, b, role):
        self.inc(role + ".hash.calls")
        self.inc(role + ".hash.bytes", len(b))
        return hashlib.sha256(b).hexdigest()

    def lookup(self, mapping, key, role):
        self.inc(role + ".lookup")
        return mapping.get(key)

    def check(self, condition, role, reason="INPUT_UNSUPPORTED"):
        self.inc(role + ".predicate")
        need(condition, reason)

@dataclass(frozen=True)
class Proof:
    call: str
    path: str
    claimed: str
    flag: object
    proof_rev: int
    envelope_digest: str

# Immutable row dictionaries are replaced, not mutated. Published view lists therefore
# hold stable row objects. No client receives a reference; responses are serialized.
class Scope:
    def __init__(self, name, epoch, meter, incremental, collect_proof):
        self.name, self.epoch = name, epoch
        self.m = meter
        self.incremental = incremental
        self.collect_proof = collect_proof
        self.reason = None
        self.inv = {}    # insertion order of unique invocations
        self.proof = []  # raw occurrence order
        self.matching = {}  # (call,path) -> occurrence indices
        self.maps, self.obls, self.details = {}, {}, {}
        self.counts = dict.fromkeys(COUNT_KEYS, 0)
        self.views = {}

    def dirty(self, *surfaces):
        for surf in surfaces:
            if surf in self.views:
                del self.views[surf]
                self.m.inc("cache.scope_surface_invalidation")

    def invalidate(self, reason):
        if self.reason is not None:
            return
        self.reason = reason
        self.inv.clear()
        self.proof.clear()
        self.matching.clear()
        self.maps.clear()
        self.obls.clear()
        self.details.clear()
        self.counts = dict.fromkeys(COUNT_KEYS, 0)
        self.dirty(*SURFACES)
        self.m.inc("state.first_invalidation")

    def occurrence(self, call, path):
        return self.m.lookup(self.matching, (call, path), "proof.key") or []

    def qualification(self, call, path):
        row = self.m.lookup(self.inv, call, "proof.invocation")
        self.m.inc("proof.association_check")
        if row is None or row[0] != path or row[1] != "returned":
            return ("N", None)
        ids = self.occurrence(call, path)
        self.m.inc("proof.multiplicity_check")
        if len(ids) != 1:
            return ("N", None)
        p = self.proof[ids[0]]
        self.m.inc("proof.flag_check")
        if type(p.flag) is not bool:
            return ("N", None)
        return ("V" if p.flag else "X", {"revision": p.proof_rev, "digest": p.envelope_digest})

    def map_row(self, call):
        path, lifecycle = self.inv[call]
        qual, anchor = self.qualification(call, path)
        self.m.inc("row.map.recompute")
        return {"call": call, "path": path, "lifecycle": lifecycle,
                "qualification": qual, "anchor": anchor}

    def obl_row(self, call):
        path, life = self.inv[call]
        self.m.inc("row.obligation.recompute")
        return {"call": call, "path": path, "unsettled": life != "returned", "reason": life}

    def detail_row(self, index):
        p = self.proof[index]
        qual, _ = self.qualification(p.call, p.path)
        self.m.inc("row.proof.recompute")
        return {"call": p.call, "path": p.path, "proofRevision": p.proof_rev,
                "proofDigest": p.claimed, "qualification": qual}

    def count_contrib(self, target, row, sign):
        self.m.inc("summary.row_contribution")
        target["total"] += sign
        returned = row["lifecycle"] == "returned"
        target["returned"] += sign if returned else 0
        target["unsettled"] += 0 if returned else sign
        key = {"V": "verified", "X": "changed", "N": "neutral"}[row["qualification"]]
        target[key] += sign

    def replace_map(self, call):
        new = self.map_row(call)
        old = self.maps.get(call)
        if new == old:
            return
        old_count = self.counts.copy()
        if old is not None:
            self.count_contrib(self.counts, old, -1)
        self.count_contrib(self.counts, new, 1)
        self.maps[call] = new
        self.m.inc("index.map_write")
        self.dirty("map")
        if self.counts != old_count:
            self.dirty("summary")

    def replace_obl(self, call):
        new = self.obl_row(call)
        if self.obls.get(call) != new:
            self.obls[call] = new
            self.m.inc("index.obligation_write")
            self.dirty("obligations")

    def replace_detail(self, i):
        new = self.detail_row(i)
        if self.details.get(i) != new:
            self.details[i] = new
            self.m.inc("index.proof_write")
            self.dirty("detail")

    def apply_checked(self, event, rev, digest):
        # Invocation/return/epoch grammar validated before this is called.
        kind = event["kind"]
        self.m.inc("state.event_apply")
        if self.reason is not None:
            return
        if kind == "malformed_required":
            self.invalidate("MALFORMED_REQUIRED")
            return
        call, path = event["call"], event["path"]
        if kind == "invoke":
            if self.m.lookup(self.inv, call, "event.invoke") is not None:
                self.invalidate("DUPLICATE_INVOCATION")
                return
            self.inv[call] = (path, "pending")
            self.m.inc("index.invocation_write")
            if self.incremental:
                self.replace_map(call)
                self.replace_obl(call)
            return
        if kind == "return":
            self.inv[call] = (path, event["disposition"])
            self.m.inc("index.invocation_write")
            if self.incremental:
                self.replace_map(call)
                self.replace_obl(call)
                ids = self.occurrence(call, path)
                if len(ids) == 1:
                    self.replace_detail(ids[0])
            return
        assert kind == "proof"
        if not self.collect_proof:
            return
        p = Proof(call, path, event["digest"], event.get("verified"), rev, digest)
        i = len(self.proof)
        ids = self.matching.setdefault((call, path), [])
        ids.append(i)
        self.proof.append(p)
        self.m.inc("index.proof_occurrence_write")
        if not self.incremental:
            return
        row = self.m.lookup(self.inv, call, "event.proof_call")
        if row is not None and row[0] == path:
            if len(ids) <= 2:
                self.replace_map(call)
        # Only the unique prior occurrence can newly become ambiguous.
        if len(ids) == 2:
            self.replace_detail(ids[0])
        self.replace_detail(i)

    def metadata(self):
        return {"scope": self.name, "epoch": self.epoch,
                "validity": "VALID" if self.reason is None else "INVALID",
                "invalidReason": self.reason}

    def full_projection(self):
        """B1 materializes one complete canonical scope once after prefix replay."""
        meta = self.metadata()
        if self.reason is not None:
            return dict(meta, rows=None, proofRows=None, obligationRows=None, summary=None)
        rows = [self.map_row(c) for c in self.inv]
        obls = [self.obl_row(c) for c in self.inv]
        details = [self.detail_row(i) for i in range(len(self.proof))]
        counts = dict.fromkeys(COUNT_KEYS, 0)
        for row in rows:
            self.count_contrib(counts, row, 1)
        self.m.inc("row.summary.recompute")
        return dict(meta, rows=rows, proofRows=details, obligationRows=obls, summary=counts)

    def surface(self, name):
        """B2 only materializes requested ordered immutable scope surfaces."""
        if name in self.views:
            self.m.inc("cache.scope_surface.hit")
            return self.views[name]
        self.m.inc("cache.scope_surface.miss")
        if self.reason is not None:
            data = None
        elif name == "map":
            data = [self.maps[c] for c in self.inv]
        elif name == "summary":
            data = self.counts.copy()
            self.m.inc("row.summary.materialize")
        elif name == "detail":
            data = [self.details[i] for i in range(len(self.proof))]
        else:
            assert name == "obligations"
            data = [self.obls[c] for c in self.inv]
        self.m.inc("scope_surface.materialize")
        v = dict(self.metadata(), data=data)
        self.views[name] = v
        return v

def fresh_scopes(m, incremental, collect_proof):
    return {s: Scope(s, 1, m, incremental, collect_proof) for s in SCOPES}

def validate_header(obj):
    need(exact(obj, ("schema", "policy", "history", "initialScopes", "retention")))
    need(obj["schema"] == "REC-M2/1" and obj["policy"] == "FINITE-EVIDENCE/1"
         and obj["history"] in ("H1", "H2") and obj["retention"] == "FIXED128/1")
    # bool must not satisfy integer 1 via equality.
    v = obj["initialScopes"]
    need(type(v) is list and len(v) == 2)
    for i, name in enumerate(SCOPES):
        need(type(v[i]) is list and len(v[i]) == 2 and v[i][0] == name
             and type(v[i][1]) is int and v[i][1] == 1)

def validate_event(event):
    need(type(event) is dict and type(event.get("kind")) is str)
    k = event["kind"]
    if k == "new_epoch":
        need(exact(event, ("kind", "nextEpoch")) and integer(event["nextEpoch"], 1))
    elif k == "malformed_required":
        need(exact(event, ("kind", "marker")) and event["marker"] == "invalid-record")
    elif k == "invoke":
        need(exact(event, ("kind", "call", "path")))
        need(ascii_string(event["call"]) and ascii_string(event["path"]))
    elif k == "return":
        need(exact(event, ("kind", "call", "path", "disposition")))
        need(ascii_string(event["call"]) and ascii_string(event["path"])
             and event["disposition"] in LIFECYCLES)
    elif k == "proof":
        keys = ("kind", "call", "path", "digest")
        need(exact(event, keys) or exact(event, keys + ("verified",)))
        need(ascii_string(event["call"]) and ascii_string(event["path"])
             and digest_str(event["digest"]))
        if "verified" in event:
            need(type(event["verified"]) is bool)
    else:
        raise Refuse("INPUT_UNSUPPORTED")

def validate_append(obj, hist, active, scopes, m):
    m.check(exact(obj, ("type", "history", "revision", "parent", "scope", "epoch",
                        "component", "event")), "append.schema")
    m.check(obj["type"] == "append" and obj["history"] == hist, "append.identity")
    m.check(obj["scope"] in SCOPES and integer(obj["epoch"], 1)
            and integer(obj["revision"], 1) and integer(obj["component"], 1)
            and digest_str(obj["parent"]), "append.types")
    validate_event(obj["event"]); m.inc("append.event_schema")
    state = scopes[obj["scope"]]
    m.check(state.epoch == obj["epoch"], "append.scope_epoch")
    m.check(obj["revision"] == active[0] + 1 and obj["revision"] <= 128, "append.revision")
    m.check(obj["parent"] == active[1], "append.parent", "PARENT_MISMATCH")
    m.check(obj["component"] == obj["revision"], "append.component", "COMPONENT_MISMATCH")
    event = obj["event"]
    if event["kind"] == "new_epoch":
        m.check(event["nextEpoch"] == state.epoch + 1, "append.next_epoch")
    elif event["kind"] == "return":
        old = m.lookup(state.inv, event["call"], "append.return_call")
        m.check(state.reason is None and old is not None and old == (event["path"], "pending"),
                "append.return_association")

def apply(scopes, obj, h, m):
    s = obj["scope"]
    ev = obj["event"]
    if ev["kind"] == "new_epoch":
        old = scopes[s]
        m.inc("cache.scope_surface_invalidation", len(old.views))
        scopes[s] = Scope(s, ev["nextEpoch"], m, old.incremental, old.collect_proof)
        m.inc("state.epoch_replacement")
    else:
        scopes[s].apply_checked(ev, obj["revision"], h)

def full_to_surfaces(all_rows):
    surfaces = {}
    for name, key in DATA_NAMES.items():
        surfaces[name] = [
            {"scope": q["scope"], "epoch": q["epoch"], "validity": q["validity"],
             "invalidReason": q["invalidReason"], "data": q[key]} for q in all_rows
        ]
    surfaces["all"] = all_rows
    return surfaces

def combine(surfaces):
    # Same scope ordering; values from one exact cut. No mutation of cached dictionaries.
    out = []
    for i in range(2):
        a = surfaces["map"][i]
        q = {k: a[k] for k in ("scope", "epoch", "validity", "invalidReason")}
        for name, key in DATA_NAMES.items():
            v = surfaces[name][i]
            if any(v[k] != q[k] for k in q.keys() if k != "data" and k not in DATA_NAMES.values()):
                raise AssertionError("mixed scope versions")
            q[key] = v["data"]
        out.append(q)
    return out

class Subject:
    def __init__(self, mode, header_line):
        need(mode in ("B1", "B2"))
        self.mode = mode
        self.m = Meter()
        self.raw_header = self.transport_read(header_line)
        self.header = self.m.decode(self.raw_header, "header")
        validate_header(self.header)
        self.history = self.header["history"]
        self.active = (0, self.m.sha(self.raw_header, "header"))
        self.chain = [self.active[1]]
        self.raw = []    # admitted canonical envelope bytes, no LF
        self.parsed = [] # immutable parsed envelope objects + authoritative digest strings
        self.scopes = self.make_live()
        self.snapshots = {} # exact pair -> cached immutable surface dictionary
        self.checkpoint = None
        self.checkpoint_hash = None
        self.reopened = False
        self.stopped = False

    def make_live(self):
        return fresh_scopes(self.m, self.mode == "B2", self.mode == "B2")

    def transport_read(self, line):
        need(type(line) is bytes)
        self.m.inc("transport.rx.bytes", len(line))
        need(line.endswith(b"\n") and line.count(b"\n") == 1)
        return line[:-1]

    def emit(self, q):
        b = self.m.dump(q, "response")
        self.m.inc("transport.tx.bytes", len(b) + 1)
        return b + b"\n"

    def refuse_append(self, reason):
        return {"status":"REJECTED", "revision":self.active[0],
                "head":self.active[1], "reason":reason}

    def refuse_other(self, reason):
        return {"status":"REJECTED", "head":handle(self.active), "reason":reason}

    def evict(self):
        for k in tuple(self.snapshots):
            if k != self.active and k[0] not in EXPOSED:
                del self.snapshots[k]
                self.m.inc("cache.snapshot_eviction")

    def append(self, obj, raw):
        validate_append(obj, self.history, self.active, self.scopes, self.m)
        d = self.m.sha(raw, "append")
        # No externally induced failure is possible after validation for finite inputs.
        # Unexpected process failures stop the block, not a pretend typed rejection.
        apply(self.scopes, obj, d, self.m)
        self.chain.append(d)
        self.raw.append(raw)
        self.parsed.append((obj, d))
        self.active = (obj["revision"], d)
        self.evict()
        return {"status":"ADMITTED", "revision":self.active[0], "head":d, "reason":None}

    def find_cut(self, obj):
        self.m.check(exact(obj, ("type","history","handle","target","surface","expectedHead")),
                     "query.schema")
        self.m.check(obj["type"] == "query" and obj["history"] == self.history
                     and handle_ok(obj["handle"]) and obj["target"] in ("HEAD", "AS_OF")
                     and obj["surface"] in SURFACES + ("all",), "query.identity")
        chosen = pair(obj["handle"])
        if obj["target"] == "HEAD":
            self.m.check(handle_ok(obj["expectedHead"]), "query.expected_shape")
            self.m.check(chosen == self.active and pair(obj["expectedHead"]) == self.active,
                         "query.head_match", "STALE_HANDLE")
            return chosen
        self.m.check(obj["expectedHead"] is None, "query.expected_shape")
        self.m.check(chosen[0] < len(self.chain) and self.chain[chosen[0]] == chosen[1],
                     "query.chain_membership", "CUT_UNKNOWN")
        self.m.check(chosen == self.active or chosen[0] in EXPOSED, "query.retention",
                     "ARCHIVE_UNAVAILABLE")
        return chosen

    def replay(self, cut, incremental):
        fresh = fresh_scopes(self.m, incremental, True)
        role = "current_prefix" if cut == self.active else "archive_prefix"
        for i in range(cut[0]):
            obj, d = self.parsed[i]
            self.m.inc(role + ".parsed_record_read")
            # No claimed raw bytes read or parsing when consuming immutable parsed records.
            apply(fresh, obj, d, self.m)
        return fresh

    def indexed_surfaces(self, scopes, requested):
        if requested == "all":
            views = {n: [scopes[s].surface(n) for s in SCOPES] for n in SURFACES}
            views["all"] = combine(views)
            self.m.inc("scope_pair.combine")
            return views
        return {requested: [scopes[s].surface(requested) for s in SCOPES]}

    def value(self, cut, surface):
        cached = self.snapshots.get(cut)
        if cached is not None and surface in cached:
            self.m.inc("cache.exact_cut.hit")
            return cached[surface]
        # Current B2 can reuse scope caches independent of cut-level view caching.
        if self.mode == "B2" and cut == self.active:
            self.m.inc("cache.exact_cut.miss")
            views = self.indexed_surfaces(self.scopes, surface)
            self.snapshots.setdefault(cut, {}).update(views)
            return views[surface]
        self.m.inc("cache.exact_cut.miss")
        # No historical replay for an unavailable cut because find_cut ran first.
        fresh = self.replay(cut, self.mode == "B2")
        if self.mode == "B1":
            values = full_to_surfaces([fresh[s].full_projection() for s in SCOPES])
        else:
            values = self.indexed_surfaces(fresh, "all")
        self.snapshots[cut] = values
        return values[surface]

    def query(self, obj):
        chosen = self.find_cut(obj)
        value = self.value(chosen, obj["surface"])
        return {"status":"OK", "head":handle(self.active), "observed":handle(chosen),
                "relation":"HEAD" if chosen == self.active else "HISTORICAL",
                "surface":obj["surface"], "value":value}

    def verify_control(self, obj, kind):
        self.m.check(exact(obj, ("type", "history", "handle", "checkpoint")),
                     "checkpoint_control.schema")
        self.m.check(obj["type"] == kind and obj["history"] == self.history and
                     handle_ok(obj["handle"]) and integer(obj["checkpoint"]) and
                     obj["checkpoint"] == 16, "checkpoint_control.identity")
        self.m.check(self.active[0] == 16 and pair(obj["handle"]) == self.active,
                     "checkpoint_control.head")

    def cp_reply(self, status):
        return {"status":status, "head":handle(self.active),
                "checkpoint":{"revision":16, "digest":self.checkpoint_hash,
                              "bytes":len(self.checkpoint)}}

    def checkpoint_create(self, obj):
        self.verify_control(obj, "checkpoint")
        need(self.checkpoint is None)
        self.m.inc("checkpoint.authoritative_header_read.bytes", len(self.raw_header))
        parsed_header = self.m.decode(self.raw_header, "checkpoint.header")
        accepted = []
        for raw in self.raw[:16]:
            self.m.inc("checkpoint.authoritative_record_read")
            self.m.inc("checkpoint.authoritative_record_read.bytes", len(raw))
            accepted.append(self.m.decode(raw, "checkpoint.envelope"))
        cp = {"schema":"REC-M2-checkpoint/1", "history":self.history, "revision":16,
              "head":self.active[1], "header":parsed_header, "accepted":accepted}
        b = self.m.dump(cp, "checkpoint.object")
        h = self.m.sha(b, "checkpoint.object")
        self.checkpoint, self.checkpoint_hash = b, h
        return self.cp_reply("CHECKPOINTED")

    def reopen(self, obj):
        self.verify_control(obj, "reopen")
        need(self.checkpoint is not None and not self.reopened)
        # Staged, independent replay. Failed integrity check is fatal, not a retry.
        try:
            b = self.checkpoint
            self.m.inc("reopen.checkpoint_read.bytes", len(b))
            need(self.m.sha(b, "reopen.checkpoint") == self.checkpoint_hash)
            cp = self.m.decode(b, "reopen.checkpoint")
            need(exact(cp, ("schema", "history", "revision", "head", "header", "accepted")))
            need(cp["schema"] == "REC-M2-checkpoint/1" and cp["history"] == self.history
                 and type(cp["revision"]) is int and cp["revision"] == 16
                 and cp["head"] == self.active[1] and type(cp["accepted"]) is list
                 and len(cp["accepted"]) == 16)
            h_obj = cp["header"]
            validate_header(h_obj)
            need(h_obj["history"] == self.history)
            h_raw = self.m.dump(h_obj, "reopen.header")
            d = self.m.sha(h_raw, "reopen.header")
            need(d == self.chain[0])
            active = (0, d)
            fresh = self.make_live()
            parsed = []
            for env in cp["accepted"]:
                validate_append(env, self.history, active, fresh, self.m)
                raw = self.m.dump(env, "reopen.envelope")
                d = self.m.sha(raw, "reopen.envelope")
                r = env["revision"]
                need(d == self.chain[r])
                apply(fresh, env, d, self.m)
                self.m.inc("reopen.replayed_record")
                parsed.append((env, d))
                active = (r, d)
            need(active == self.active)
        except Exception:
            self.stopped = True
            raise RuntimeError("checkpoint verification/replay failed: block stops") from None
        self.scopes = fresh
        self.header, self.parsed = h_obj, parsed
        self.m.inc("cache.snapshot_eviction", len(self.snapshots))
        self.snapshots.clear()
        self.reopened = True
        return self.cp_reply("REOPENED")

    def process(self, line):
        if self.stopped:
            raise RuntimeError("block stopped")
        self.m.phase = "input"
        typ = None
        try:
            raw = self.transport_read(line)
            obj = self.m.decode(raw, "request", True)
            need(type(obj) is dict and type(obj.get("type")) is str)
            typ = obj["type"]
            self.m.phase = typ
            if typ == "append":
                answer = self.append(obj, raw)
            elif typ == "query":
                answer = self.query(obj)
            elif typ == "checkpoint":
                answer = self.checkpoint_create(obj)
            elif typ == "reopen":
                answer = self.reopen(obj)
            else:
                raise Refuse("INPUT_UNSUPPORTED")
        except Refuse as e:
            self.m.phase = "reject"
            # The scheduled malformed literal is an attempted append.
            answer = self.refuse_append(str(e)) if typ == "append" or str(e) == "INVALID_JSON" else self.refuse_other(str(e))
        except Exception:
            self.stopped = True
            raise
        return self.emit(answer)

    # Only actual deterministic byte representations, not RSS. Driver can call
    # audit_state at prespecified milestones. It is diagnostic, not service.
    def audit_state(self):
        old = self.m.phase
        self.m.phase = "audit"
        try:
            # Independent serialized representations are reported separately. The
            # parsed-record representation repeats raw ledger content and is not free.
            parsed_record_bytes = len(self.m.dump(
                [{"event": obj, "envelope_digest": d} for obj,d in self.parsed],
                "retained.parsed"))
            chain_bytes = len(self.m.dump(self.chain, "retained.chain_index"))
            indexes = {}
            for name, state in self.scopes.items():
                indexes[name] = {"epoch": state.epoch, "invalidReason": state.reason,
                    "inv": [[k,list(v)] for k,v in state.inv.items()],
                    "proof": [{"call":p.call, "path":p.path, "claimed":p.claimed,
                               "flag":p.flag, "revision":p.proof_rev,
                               "envelope_digest":p.envelope_digest} for p in state.proof],
                    "matching": [[list(k),v] for k,v in state.matching.items()],
                    "maps": [state.maps[k] for k in state.inv if k in state.maps],
                    "obligations": [state.obls[k] for k in state.inv if k in state.obls],
                    "details": [[i,state.details[i]] for i in sorted(state.details)],
                    "counts":state.counts}
            index_bytes = len(self.m.dump(indexes, "retained.scope_index"))
            # For cache diagnostic, use ids of shared objects via a deterministic
            # traversal. A reference ID assigned by order is not a memory address.
            roots = {"scope_views": {s:self.scopes[s].views for s in SCOPES},
                     "snapshots":[{"cut":handle(k),"views":v} for k,v in sorted(self.snapshots.items())]}
            nodes, seen = [], {}
            def encode_shared(v):
                if type(v) not in (dict,list):
                    return v
                key = id(v)
                if key in seen:
                    return {"ref":seen[key]}
                ident = len(nodes)
                seen[key] = ident
                nodes.append(None)
                payload = ([[k,encode_shared(v[k])] for k in sorted(v)] if type(v) is dict
                           else [encode_shared(x) for x in v])
                nodes[ident] = {"type":"dict" if type(v) is dict else "list", "value":payload}
                return {"ref":ident}
            root = encode_shared(roots)
            cache_graph_bytes = len(self.m.dump({"root":root,"nodes":nodes}, "retained.cache_graph"))
            return {"authoritative_bytes":len(self.raw_header)+sum(map(len,self.raw)),
                    "checkpoint_bytes":0 if self.checkpoint is None else len(self.checkpoint),
                    "parsed_record_diagnostic_bytes":parsed_record_bytes,
                    "chain_diagnostic_bytes":chain_bytes,
                    "scope_index_diagnostic_bytes":index_bytes,
                    "cache_graph_diagnostic_bytes":cache_graph_bytes}
        finally:
            self.m.phase = old

# Driver API: instance = Subject("B1"|"B2", canonical_header_line)
# For every raw command line: output = instance.process(raw_line)
# Capture counter deltas by sorted (phase, metric) keys; externally pin input and output.
# At fixed milestones call audit_state separately; diagnostic encoding is not service cost.
# This file deliberately has no executable main, generator, expected, fixture or tests.
