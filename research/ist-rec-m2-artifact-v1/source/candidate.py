from collections import OrderedDict
from dataclasses import dataclass,field

NEED_RETURN=1
NEED_SINGLETON=2
NEED_FLAG=4

@dataclass
class Residual:
    path: str
    life: str="pending"
    remaining: int=NEED_RETURN|NEED_SINGLETON|NEED_FLAG
    singleton: object=None  # position in raw proof stream, only if exactly one
    flag: object=None
    anchor: object=None  # exact envelope revision,digest when singleton flag exists

    def result(self,count):
        count("residual_decision_reads")
        if self.remaining:
            return "N",None
        if type(self.flag) is not bool or self.anchor is None:
            raise AssertionError("discharged obligation without typed evidence")
        return ("V" if self.flag else "X"),self.anchor

@dataclass(frozen=True)
class Proof:
    call: str
    path: str
    revision: int
    envelope_digest: str
    asserted_digest: str
    flag: object=None

@dataclass
class Multiplicity:
    n: int=0
    singleton: object=None

@dataclass
class ScopeState:
    scope: str
    epoch: int=1
    invalid: object=None
    residual: dict=field(default_factory=OrderedDict)
    raw_proofs: list=field(default_factory=list)
    matching: dict=field(default_factory=dict)
    summary: dict=field(default_factory=lambda:dict(total=0,returned=0,verified=0,
        changed=0,neutral=0,unsettled=0))
    dirty_version: int=0

    def clear_indices(self,count):
        # Record structural cardinalities without a hidden iteration over a
        # key's proof occurrences: matching is scalar multiplicity, not a list.
        count("residual_entries_discarded",len(self.residual))
        count("raw_proof_entries_discarded",len(self.raw_proofs))
        count("multiplicity_entries_discarded",len(self.matching))
        self.residual.clear()
        self.raw_proofs.clear()
        self.matching.clear()

    def clear_epoch(self,nxt,count):
        self.clear_indices(count)
        self.epoch=nxt
        self.invalid=None
        self.summary=dict(total=0,returned=0,verified=0,changed=0,neutral=0,unsettled=0)
        self.dirty_version+=1
        count("epoch_resets")

    def poison(self,why,count):
        if self.invalid is None:
            self.invalid=why
            self.clear_indices(count)
            self.summary=None
            self.dirty_version+=1
            count("scope_poison_resets")

    def can_return(self,event,count):
        count("identity_checks")
        ob=self.residual.get(event["call"])
        return (self.invalid is None and ob is not None and
                ob.path==event["path"] and ob.life=="pending")

    def observe_proof_group(self,ob,group,count):
        # Residual is the sole proof sufficiency decision record.
        # Do not read a raw proof for cardinality >1; no old proof row
        # qualification to mutate. Historical replay reconstructs at old cut.
        if group is None or group.n!=1:
            ob.remaining|=NEED_SINGLETON|NEED_FLAG
            ob.singleton=None
            ob.flag=None
            ob.anchor=None
        else:
            count("proof_checks") # actual singleton raw occurrence dereference
            count("raw_proof_reads")
            p=self.raw_proofs[group.singleton]
            ob.remaining&=~NEED_SINGLETON
            ob.singleton=group.singleton
            if type(p.flag) is bool:
                ob.remaining&=~NEED_FLAG
                ob.flag=p.flag
                ob.anchor=(p.revision,p.envelope_digest)
            else:
                ob.remaining|=NEED_FLAG
                ob.flag=None
                ob.anchor=None
        count("residual_state_writes")

    def update_summary(self,old,new,count):
        oq,_=old; nq,_=new
        if oq!=nq:
            label={"N":"neutral","V":"verified","X":"changed"}
            self.summary[label[oq]]-=1
            self.summary[label[nq]]+=1
            count("summary_counter_writes",2)

    def apply_admitted(self,event,revision,digest,count):
        k=event["kind"]
        count("event_checks")
        if k=="new_epoch":
            self.clear_epoch(event["nextEpoch"],count)
            return
        if self.invalid:
            return
        if k=="malformed_required":
            self.poison("MALFORMED_REQUIRED",count)
            return
        call=event["call"]; path=event["path"]
        if k=="invoke":
            count("identity_checks")
            if call in self.residual:
                self.poison("DUPLICATE_INVOCATION",count)
                return
            ob=Residual(path)
            self.residual[call]=ob
            count("residual_entries_written")
            self.summary["total"]+=1
            self.summary["neutral"]+=1
            self.summary["unsettled"]+=1
            count("summary_counter_writes",3)
            # Proof can occur before invocation, with exact association.
            count("proof_checks") # multiplicity lookup
            group=self.matching.get((call,path))
            self.observe_proof_group(ob,group,count)
            # NEED_RETURN remains set so initial qualification always N.
        elif k=="return":
            # Wrapper preflight has already checked exact pending tuple.
            count("identity_checks")
            ob=self.residual[call]
            old=ob.result(count)
            ob.life=event["disposition"]
            if ob.life=="returned":
                ob.remaining&=~NEED_RETURN
                self.summary["returned"]+=1
                self.summary["unsettled"]-=1
                count("summary_counter_writes",2)
            count("residual_state_writes")
            self.update_summary(old,ob.result(count),count)
        elif k=="proof":
            p=Proof(call,path,revision,digest,event["digest"],event.get("verified"))
            pos=len(self.raw_proofs)
            self.raw_proofs.append(p)
            count("raw_proof_entries_written")
            count("proof_checks") # exact key multiplicity access
            group=self.matching.get((call,path))
            if group is None:
                group=Multiplicity(1,pos)
                self.matching[(call,path)]=group
                count("multiplicity_entries_written")
            else:
                group.n+=1
                group.singleton=None
                count("multiplicity_state_writes")
            count("identity_checks")
            ob=self.residual.get(call)
            if ob is not None and ob.path==path:
                old=ob.result(count)
                self.observe_proof_group(ob,group,count)
                self.update_summary(old,ob.result(count),count)
        else:
            raise AssertionError("unadmitted event")
        self.dirty_version+=1

    def project(self,surface,count):
        base=dict(scope=self.scope,epoch=self.epoch,
                  validity="VALID" if self.invalid is None else "INVALID",
                  invalidReason=self.invalid)
        def maps():
            out=[]
            for call,ob in self.residual.items():
                count("residual_projection_entries_read")
                q,a=ob.result(count)
                out.append(dict(call=call,path=ob.path,lifecycle=ob.life,
                    qualification=q,anchor=None if a is None else
                    dict(revision=a[0],digest=a[1])))
                count("materialized_rows")
            return out
        def details():
            out=[]
            for pos,p in enumerate(self.raw_proofs):
                count("raw_proof_reads")
                count("identity_checks")
                ob=self.residual.get(p.call)
                q="N"
                if ob is not None and ob.path==p.path:
                    count("residual_projection_entries_read")
                    # The exact raw position is part of the residual witness.
                    # No raw row is ever assigned a stored mutable qualification.
                    if ob.singleton==pos:
                        q,_=ob.result(count)
                out.append(dict(call=p.call,path=p.path,proofRevision=p.revision,
                    proofDigest=p.asserted_digest,qualification=q))
                count("materialized_rows")
            return out
        def obligations():
            out=[]
            for call,ob in self.residual.items():
                count("residual_projection_entries_read")
                out.append(dict(call=call,path=ob.path,unsettled=ob.life!="returned",
                                reason=ob.life))
                count("materialized_rows")
            return out
        def summaries():
            count("summary_snapshot_reads")
            return dict(self.summary)
        make={"map":maps,"detail":details,"obligations":obligations,"summary":summaries}
        keys={"map":"rows","detail":"proofRows","obligations":"obligationRows","summary":"summary"}
        if surface=="all":
            return dict(base,**{keys[k]:None if self.invalid else make[k]()
                for k in ("map","detail","obligations","summary")})
        return dict(base,data=None if self.invalid else make[surface]())

import collections
import hashlib
import json
import re

MAXINT=2147483647
EXPOSED=frozenset((0,16,17,21,22,32,128))
SURFACES=("map","summary","detail","obligations")
DISPOSITIONS=frozenset(("returned","error","cancelled","recovery_unknown"))

class Reject(ValueError):
    def __init__(self,reason="INPUT_UNSUPPORTED"):
        self.reason=reason
        super().__init__(reason)

class RejectWithShape(Reject):
    def __init__(self,reason,obj):
        super().__init__(reason)
        self.parsed=obj

class StageFailure(RuntimeError):
    pass

def is_int(x):
    return type(x) is int and 0<=x<=MAXINT

def is_ascii(x):
    return type(x) is str and all(32<=ord(c)<=126 for c in x)

def is_digest(x):
    return type(x) is str and re.fullmatch(r"[0-9a-f]{64}",x) is not None

def exact(obj,*names):
    return type(obj) is dict and set(obj)==set(names)

def valid_value(x):
    if x is None or type(x) is bool: return True
    if is_int(x) or is_ascii(x): return True
    if type(x) is list: return all(valid_value(y) for y in x)
    if type(x) is dict: return all(is_ascii(k) and valid_value(v) for k,v in x.items())
    return False

def canonical(obj):
    return json.dumps(obj,ensure_ascii=True,sort_keys=True,
                      separators=(",",":"),allow_nan=False).encode("ascii")

def unique_pairs(pairs):
    out={}
    for k,v in pairs:
        if k in out: raise Reject()
        out[k]=v
    return out

def parse_bad_number(s):
    raise Reject()

def make_header(history):
    return dict(schema="REC-M2/1",policy="FINITE-EVIDENCE/1",
       history=history,initialScopes=[["A",1],["B",1]],retention="FIXED128/1")

def handle(revision,digest):
    return dict(revision=revision,digest=digest)

def valid_handle(h):
    return exact(h,"revision","digest") and is_int(h["revision"]) and is_digest(h["digest"])

class Subject:
    def __init__(self):
        self.totals=collections.defaultdict(collections.Counter)
        self.phase="initialization"
        self.history=None
        self.header=None
        self.raw=[]   # original accepted canonical envelopes, no LF
        self.cuts={}  # exact admitted revision -> canonical complete envelope digest
        self.rev=0
        self.head=None
        self.states={}
        self.current_cache={} # (scope,epoch,dirty_version,surface), only current scope versions
        self.history_cache={} # (revision,digest) -> {surface: fully projected result}
        self.cp=None # raw canonical checkpoint bytes only
        self.cp_hash=None
        self.reopened=False
        self.failed=False

    def count(self,k,n=1):
        if n<0: raise StageFailure("negative instrumentation")
        self.totals[self.phase][k]+=n

    def set_phase(self,p):
        self.phase=p

    def encode(self,obj,purpose):
        b=canonical(obj)
        self.count("canonicalize_calls")
        self.count("canonicalize_output_bytes",len(b))
        self.count(purpose+"_serialize_calls")
        self.count(purpose+"_serialize_bytes",len(b))
        return b

    def decode(self,b,require_canonical=True):
        self.count("parse_calls")
        self.count("parse_input_bytes",len(b))
        # Literal malformed outer text is separately typed under the public plan.
        try:
            txt=b.decode("ascii")
            obj=json.loads(txt,object_pairs_hook=unique_pairs,
               parse_float=parse_bad_number,parse_constant=parse_bad_number)
        except (UnicodeDecodeError,json.JSONDecodeError):
            raise Reject("INVALID_JSON" if b==b"{" else "INPUT_UNSUPPORTED")
        except (RecursionError,OverflowError,ValueError) as e:
            if isinstance(e,Reject): raise
            raise Reject()
        try:
            if not valid_value(obj): raise RejectWithShape("INPUT_UNSUPPORTED",obj)
        except RecursionError:
            raise RejectWithShape("INPUT_UNSUPPORTED",obj)
        if require_canonical:
            self.count("canonicalize_input_bytes",len(b))
            if self.encode(obj,"input_canonical")!=b:
                raise RejectWithShape("INPUT_UNSUPPORTED",obj)
        return obj

    def digest(self,b):
        self.count("hash_calls")
        self.count("hash_input_bytes",len(b))
        return hashlib.sha256(b).hexdigest()

    def now(self):
        return handle(self.rev,self.head)

    def new_states(self):
        return {s:ScopeState(s) for s in ("A","B")}

    def header_validate(self,obj,b):
        if not exact(obj,"schema","policy","history","initialScopes","retention"):
            raise Reject()
        hist=obj["history"]
        if not type(hist) is str or hist not in ("H1","H2"):
            raise Reject()
        # Exact canonical bytes prevent bool/int equality alias.
        if b!=self.encode(make_header(hist),"header_canonical"):
            raise Reject()
        return hist

    def event_validate(self,e):
        self.count("event_checks")
        if type(e) is not dict or not type(e.get("kind")) is str: raise Reject()
        k=e["kind"]
        if k=="invoke": fields=("kind","call","path")
        elif k=="return": fields=("kind","call","path","disposition")
        elif k=="proof":
            fields=("kind","call","path","digest")
            if "verified" in e: fields+=("verified",)
        elif k=="new_epoch": fields=("kind","nextEpoch")
        elif k=="malformed_required": fields=("kind","marker")
        else: raise Reject()
        if not exact(e,*fields): raise Reject()
        if k in ("invoke","return","proof"):
            if not (is_ascii(e["call"]) and e["call"] and is_ascii(e["path"]) and
                    e["path"]): raise Reject()
        if k=="return":
            if type(e["disposition"]) is not str or e["disposition"] not in DISPOSITIONS:
                raise Reject()
        elif k=="proof":
            if not is_digest(e["digest"]): raise Reject()
            if "verified" in e and type(e["verified"]) is not bool: raise Reject()
        elif k=="new_epoch":
            if not is_int(e["nextEpoch"]) or e["nextEpoch"]<1: raise Reject()
        elif k=="malformed_required":
            if e["marker"]!="invalid-record": raise Reject()
        return k

    def envelope_validate(self,o,rev,head,states):
        self.count("identity_checks")
        if not exact(o,"type","history","revision","parent","scope","epoch","component","event"):
            raise Reject()
        if o["type"]!="append" or o["history"]!=self.history:
            raise Reject()
        sc=o["scope"]
        if type(sc) is not str or sc not in ("A","B"): raise Reject()
        if not is_int(o["epoch"]) or o["epoch"]==0: raise Reject()
        if not is_int(o["revision"]) or o["revision"]==0: raise Reject()
        if not is_digest(o["parent"]) or not is_int(o["component"]): raise Reject()
        if o["epoch"]!=states[sc].epoch: raise Reject()
        k=self.event_validate(o["event"])
        if k=="new_epoch" and o["event"]["nextEpoch"]!=o["epoch"]+1: raise Reject()
        if rev>=128: raise Reject()  # finite contract bound
        if o["revision"]!=rev+1 or o["parent"]!=head:
            raise Reject("PARENT_MISMATCH")
        if o["component"]!=o["revision"]: raise Reject("COMPONENT_MISMATCH")
        # Unsupported return association is rejected BEFORE accepted head moves.
        if k=="return":
            if not states[sc].can_return(o["event"],self.count): raise Reject()
        return sc

    def discard_cache_scope(self,s):
        # Count every real scanned key, not merely keys that are erased.
        for k in list(self.current_cache):
            self.count("cache_keys_scanned")
            if k[0]==s:
                del self.current_cache[k]
                self.count("cache_entries_evicted")

    def discard_all_caches(self):
        self.count("cache_entries_evicted",len(self.current_cache))
        for submap in self.history_cache.values():
            self.count("cache_cut_groups_scanned")
            self.count("cache_entries_evicted",2*len(submap))
        self.current_cache.clear()
        self.history_cache.clear()

    def apply(self,s,o,d,states):
        states[s].apply_admitted(o["event"],o["revision"],d,self.count)

    def append(self,o,b):
        previous=self.rev
        try:
            s=self.envelope_validate(o,self.rev,self.head,self.states)
        except Reject as e:
            return dict(status="REJECTED",revision=self.rev,head=self.head,reason=e.reason)
        d=self.digest(b)
        old_version=self.states[s].dirty_version
        self.apply(s,o,d,self.states)
        if self.states[s].dirty_version!=old_version: self.discard_cache_scope(s)
        # In-memory atomic assumption within finite grammar, no physical effects.
        self.raw.append(b)
        self.count("authoritative_bytes_written",len(b))
        self.count("authoritative_records_written")
        self.rev=o["revision"]; self.head=d; self.cuts[self.rev]=d
        # Current cached projections are retained only for unchanged scope.
        # Historical views can exist solely for policy-exposed cuts.
        for key in list(self.history_cache):
            self.count("cache_cut_groups_scanned")
            if key[0] not in EXPOSED:
                self.count("cache_entries_evicted",2*len(self.history_cache[key]))
                del self.history_cache[key]
        if self.rev!=previous+1: raise StageFailure("revision invariant")
        return dict(status="ADMITTED",revision=self.rev,head=self.head,reason=None)

    def query_validate(self,o):
        self.count("identity_checks")
        if not exact(o,"type","history","handle","target","surface","expectedHead"): raise Reject()
        if o["type"]!="query" or o["history"]!=self.history or not valid_handle(o["handle"]):
            raise Reject()
        if type(o["target"]) is not str or o["target"] not in ("HEAD","AS_OF"): raise Reject()
        if type(o["surface"]) is not str or o["surface"] not in SURFACES+("all",): raise Reject()
        if o["target"]=="HEAD" and not valid_handle(o["expectedHead"]): raise Reject()
        if o["target"]=="AS_OF" and o["expectedHead"] is not None: raise Reject()

    def replay_prefix(self,header_bytes,read_envelopes,expected_revision,expected_digest):
        # No old semantic state reuse. Iterator defined by authorized query or checkpoint.
        h=self.decode(header_bytes)
        hist=self.header_validate(h,header_bytes)
        if hist!=self.history: raise StageFailure("history mismatch")
        local_rev=0
        local_head=self.digest(header_bytes)
        states=self.new_states()
        cuts={0:local_head}
        self.count("rebuild_index_entries")
        for b in read_envelopes:
            o=self.decode(b)
            sc=self.envelope_validate(o,local_rev,local_head,states)
            local_head=self.digest(b)
            self.apply(sc,o,local_head,states)
            local_rev=o["revision"]; cuts[local_rev]=local_head
            self.count("replayed_envelopes")
            self.count("rebuild_index_entries")
        if local_rev!=expected_revision or local_head!=expected_digest:
            raise StageFailure("replay head mismatch")
        return states,cuts

    def current_projection(self,surface):
        result=[]
        for s in ("A","B"):
            st=self.states[s]
            key=(s,st.epoch,st.dirty_version,surface)
            if key in self.current_cache:
                self.count("cache_hits")
            else:
                self.count("cache_misses")
                self.current_cache[key]=st.project(surface,self.count)
                self.count("cache_entries_written")
            result.append(self.current_cache[key])
        return result

    def archive_project(self,r,d,surface):
        key=(r,d)
        by_surface=self.history_cache.get(key)
        if by_surface is not None and surface in by_surface:
            self.count("cache_hits",2)
            return by_surface[surface]
        self.count("cache_misses",2)
        old=self.phase
        self.set_phase("archive_reconstruct")
        self.count("archive_bytes_read",len(self.header))
        self.count("archive_records_read")  # header
        def inputs():
            for b in self.raw[:r]:
                self.count("archive_bytes_read",len(b)); self.count("archive_records_read")
                yield b
        try:
            st,_=self.replay_prefix(self.header,inputs(),r,d)
        except Reject as e:
            raise StageFailure("authorized historical replay rejected") from e
        finally:
            self.set_phase(old)
        result=[st[s].project(surface,self.count) for s in ("A","B")]
        self.history_cache.setdefault(key,{})[surface]=result
        self.count("cache_entries_written",2)
        return result

    def query(self,o):
        try:
            self.query_validate(o)
            h=o["handle"]; r=h["revision"]; d=h["digest"]; surface=o["surface"]
            self.count("identity_checks")
            if o["target"]=="HEAD":
                if h!=self.now() or o["expectedHead"]!=self.now(): raise Reject("STALE_HANDLE")
            else:
                if self.cuts.get(r)!=d: raise Reject("CUT_UNKNOWN")
                if r!=self.rev and r not in EXPOSED: raise Reject("ARCHIVE_UNAVAILABLE")
        except Reject as e:
            return dict(status="REJECTED",head=self.now(),reason=e.reason)
        current=r==self.rev
        value=self.current_projection(surface) if current else self.archive_project(r,d,surface)
        return dict(status="OK",head=self.now(),observed=handle(r,d),
                    relation="HEAD" if current else "HISTORICAL",surface=surface,value=value)

    def cp_validate(self,o,kind):
        self.count("identity_checks")
        if not exact(o,"type","history","handle","checkpoint"):
            raise Reject()
        if o["type"]!=kind or o["history"]!=self.history or not valid_handle(o["handle"]):
            raise Reject()
        if not is_int(o["checkpoint"]) or o["checkpoint"]!=16 or self.rev!=16 or o["handle"]!=self.now():
            raise Reject()
        if kind=="checkpoint" and self.cp is not None: raise Reject()
        if kind=="reopen" and (self.cp is None or self.reopened): raise Reject()

    def checkpoint(self,o):
        try: self.cp_validate(o,"checkpoint")
        except Reject as e: return dict(status="REJECTED",head=self.now(),reason=e.reason)
        self.count("checkpoint_build_ledger_bytes_read",len(self.header))
        self.count("checkpoint_build_ledger_records_read")
        h=self.decode(self.header)
        events=[]
        for b in self.raw:
            self.count("checkpoint_build_ledger_bytes_read",len(b))
            self.count("checkpoint_build_ledger_records_read")
            events.append(self.decode(b))
        if len(events)!=16: raise StageFailure("checkpoint length")
        self.cp=self.encode(dict(schema="REC-M2-checkpoint/1",history=self.history,
            revision=self.rev,head=self.head,header=h,accepted=events),"checkpoint")
        self.cp_hash=self.digest(self.cp)
        return dict(status="CHECKPOINTED",head=self.now(),checkpoint=dict(
            revision=16,digest=self.cp_hash,bytes=len(self.cp)))

    def reopen(self,o):
        try: self.cp_validate(o,"reopen")
        except Reject as e: return dict(status="REJECTED",head=self.now(),reason=e.reason)
        # Only scalar expected active cut and checkpoint digest survive cold transition.
        expected_rev=self.rev; expected_head=self.head; cp_hash=self.cp_hash
        self.discard_all_caches()
        self.count("cold_scope_state_discarded",len(self.states))
        self.count("cold_cut_index_entries_discarded",len(self.cuts))
        for st in self.states.values():
            self.count("cold_scope_reset_iterations")
            self.count("cold_residual_entries_discarded",len(st.residual))
            self.count("cold_raw_proof_entries_discarded",len(st.raw_proofs))
            self.count("cold_multiplicity_entries_discarded",len(st.matching))
            self.count("cold_summary_entries_discarded",
                       0 if st.summary is None else len(st.summary))
        self.states={}; self.cuts={}
        try:
            self.count("cold_checkpoint_bytes_read",len(self.cp))
            if self.digest(self.cp)!=cp_hash: raise StageFailure("checkpoint digest mismatch")
            cp=self.decode(self.cp)
            if (not exact(cp,"schema","history","revision","head","header","accepted")
                or cp["schema"]!="REC-M2-checkpoint/1" or cp["history"]!=self.history
                or not is_int(cp["revision"]) or cp["revision"]!=expected_rev
                or cp["head"]!=expected_head or type(cp["accepted"]) is not list
                or len(cp["accepted"])!=16):
                raise StageFailure("checkpoint shape identity mismatch")
            h=self.encode(cp["header"],"cold_header_reencode")
            def inputs():
                for e in cp["accepted"]:
                    yield self.encode(e,"cold_envelope_reencode")
            self.states,self.cuts=self.replay_prefix(h,inputs(),expected_rev,expected_head)
            self.reopened=True
        except Reject as e:
            raise StageFailure("checkpoint replay rejected") from e
        return dict(status="REOPENED",head=self.now(),checkpoint=dict(
            revision=16,digest=cp_hash,bytes=len(self.cp)))

    def consume(self,transport):
        # Public input bytes include one LF. Return reply bytes incl LF or None for H0.
        # No source I/O. Driver must preserve prefix results if StageFailure.
        if self.failed: raise StageFailure("stage already stopped")
        if type(transport) is not bytes or not transport.endswith(b"\n"):
            raise StageFailure("transport requires one record with LF")
        b=transport[:-1]
        if b"\n" in b: raise StageFailure("multiple transport records")
        self.set_phase("header" if self.history is None else "request_parse")
        self.count("transport_bytes_consumed",len(transport))
        self.count("transport_records_consumed")
        try:
            if self.history is None:
                o=self.decode(b)
                self.history=self.header_validate(o,b)
                self.header=b; self.head=self.digest(b); self.cuts={0:self.head}
                self.states=self.new_states()
                self.count("authoritative_bytes_written",len(b))
                self.count("authoritative_records_written")
                return None
            # classify raw input parse costs separately; driver associates top-level parse
            # with the specific request sequence class from public command tags.
            try: o=self.decode(b)
            except Reject as e:
                parsed=getattr(e,"parsed",None)
                kind=parsed.get("type") if type(parsed) is dict else None
                if kind in ("query","checkpoint","reopen"):
                    self.set_phase("command_rejected")
                    answer=dict(status="REJECTED",head=self.now(),reason=e.reason)
                else:
                    self.set_phase("append_rejected")
                    answer=dict(status="REJECTED",revision=self.rev,head=self.head,reason=e.reason)
            else:
                k=o.get("type") if type(o) is dict else None
                if k=="append":
                    self.set_phase("append")
                    answer=self.append(o,b)
                elif k=="query":
                    self.set_phase("query")
                    answer=self.query(o)
                elif k=="checkpoint":
                    self.set_phase("checkpoint")
                    answer=self.checkpoint(o)
                elif k=="reopen":
                    self.set_phase("cold_reopen")
                    answer=self.reopen(o)
                else:
                    self.set_phase("append_rejected")
                    answer=dict(status="REJECTED",revision=self.rev,head=self.head,
                                reason="INPUT_UNSUPPORTED")
            reply=self.encode(answer,"reply")+b"\n"
            self.count("output_transport_bytes",len(reply))
            return reply
        except (StageFailure,Reject) as e:
            self.failed=True
            raise StageFailure(str(e)) from e
        except Exception:
            self.failed=True
            raise

    def counter_state(self):
        # Copy counters without introducing mutable alias; common adapter derives deltas.
        return {p:dict(c) for p,c in self.totals.items()}

    def retained_state_for_instrument(self):
        # Representation of retained data only; deleted transient data not attributed as retained.
        # Serialize through shared common instrumentation, not as extra candidate semantic work.
        # All dict/list orders deterministic in canonical serialization.
        def scope_repr(st):
            return dict(scope=st.scope,epoch=st.epoch,invalid=st.invalid,
              dirtyVersion=st.dirty_version,summary=st.summary,
              residual=[[call,dict(path=ob.path,life=ob.life,
                         remaining=ob.remaining,singleton=ob.singleton,
                         flag=ob.flag,anchor=ob.anchor)]
                         for call,ob in st.residual.items()],
              proofs=[dict(call=p.call,path=p.path,revision=p.revision,
                  envelopeDigest=p.envelope_digest,assertedDigest=p.asserted_digest,
                  flag=p.flag) for p in st.raw_proofs],
              matching=[[list(key),dict(n=group.n,singleton=group.singleton)]
                        for key,group in st.matching.items()])
        return dict(authoritativeBytes=(0 if self.header is None else len(self.header))+
                     sum(len(b) for b in self.raw),checkpointBytes=0 if self.cp is None else len(self.cp),
                     derived=dict(cuts=[[r,d] for r,d in self.cuts.items()],
                       revision=self.rev,head=self.head,checkpointDigest=self.cp_hash,reopened=self.reopened,
                       states=[scope_repr(self.states[s]) for s in ("A","B") if s in self.states],
                       currentCache=[[list(k),v] for k,v in self.current_cache.items()],
                       historyCache=[[list(k),v] for k,v in self.history_cache.items()]))
