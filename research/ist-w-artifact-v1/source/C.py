"""Independent C, W-DOCX receipt transfer Rev2 public finite service.
Source-only. No fixture values, oracle, B1/B2 code, file IO, native app or physical-current claim.
"""
import copy
import hashlib
import json
import re
from collections import OrderedDict,Counter
from dataclasses import dataclass

SCHEMA='W-DOCX-transfer/1'
POLICY='RECEIPT-ONLY/1'
BLOCKS=frozenset('T'+str(i).zfill(2) for i in range(1,9))
APPEND_CAP={'T'+str(i).zfill(2):(7 if i<=4 else 6) for i in range(1,9)}
PATHS=('A/report.docx','B/report.docx')
OPS=('read','edit_primary','edit_note')
MAXREV=52

class Reject(ValueError):
    pass

class StageFailure(RuntimeError):
    pass

def need(ok,why='INPUT_UNSUPPORTED'):
    if not ok:raise Reject(why)

def exact(o,*keys):return type(o) is dict and set(o)==set(keys)
def integer(x,lo,hi):return type(x) is int and lo<=x<=hi
def ascii_text(x):return type(x) is str and x.isascii()
def digest_ok(x):return type(x) is str and re.fullmatch(r'[0-9a-f]{64}',x) is not None
def canonical(x):
    return json.dumps(x,sort_keys=True,separators=(',',':'),ensure_ascii=True,allow_nan=False).encode('ascii')
def wire(x):return canonical(x)+b'\n'

def unique_pairs(xs):
    o={}
    for k,v in xs:
        need(k not in o);o[k]=v
    return o

def bad_number(_):raise Reject('INPUT_UNSUPPORTED')

def valid_view(v):
    return (exact(v,'paragraphs','table') and type(v['paragraphs']) is list and
            len(v['paragraphs'])==5 and all(type(x) is str for x in v['paragraphs']) and
            type(v['table']) is list and len(v['table'])==4 and
            all(type(row) is list and len(row)==2 and all(type(x) is str for x in row) for row in v['table']))

def paragraph_intent(x,at):
    return exact(x,'kind','index','value') and x['kind']=='paragraph' and integer(x['index'],at,at) and ascii_text(x['value'])

def cell_intent(x):
    return exact(x,'kind','row','col','value') and x['kind']=='cell' and integer(x['row'],0,3) and integer(x['col'],0,1) and ascii_text(x['value'])

def valid_intent(op,i):
    if op=='read':return i is None
    if type(i) is not list:return False
    if op=='edit_primary':
        return len(i)==2 and paragraph_intent(i[0],0) and cell_intent(i[1])
    if op=='edit_note':
        return len(i)==1 and paragraph_intent(i[0],4)
    return False

def valid_receipt(r):
    if not exact(r,'seq','op','path','status','returned','tool'):return False
    if not integer(r['seq'],0,MAXREV-1) or type(r['op']) is not str or r['op'] not in OPS:return False
    if type(r['path']) is not str or r['path'] not in PATHS or r['status']!='returned' or r['tool']!='python-docx/1.2.0':return False
    if r['op']!='read':return r['returned'] is None
    a=r['returned']
    return exact(a,'view','observed_sha256') and valid_view(a['view']) and digest_ok(a['observed_sha256'])

@dataclass(frozen=True)
class ReadObservation:
    seq:int
    digest:str
    view_bytes:bytes

@dataclass(frozen=True)
class EditResidual:
    seq:int
    op:str
    phase:str
    baseline:int|None
    required_view:bytes|None=None
    linked_read:int|None=None
    linked_digest:str|None=None

    def map_row(self):
        # Canonical obligation state is the only decision authority.
        if self.phase=='MATCHED':
            warrant='READBACK_MATCH';reason='NONE'
        elif self.phase=='MISMATCHED':
            warrant='READBACK_MISMATCH';reason='OBSERVATION_DIFFERS'
        elif self.phase=='NEED_READBACK':
            warrant='UNAVAILABLE';reason='NO_READBACK'
        elif self.phase in ('NO_BASELINE','NO_DECLARED_CHANGE','INTERVENING_VISIBLE_EDIT'):
            warrant='UNAVAILABLE';reason=self.phase
        else:
            raise StageFailure('unknown residual phase')
        return dict(seq=self.seq,op=self.op,disposition='RETURNED',warrant=warrant,reason=reason,
            baselineReadSeq=self.baseline,readbackSeq=self.linked_read,readbackDigest=self.linked_digest)

class PathState:
    def __init__(self,path):
        self.path=path
        self.operations=OrderedDict() # seq -> immutable read or residual
        self.reads=OrderedDict()
        self.last_read=None
        self.last_edit=None
        self.pending_seq=None
        self.version=0

    def read(self,obs,count):
        self.operations[obs.seq]=obs
        self.reads[obs.seq]=obs
        self.last_read=obs.seq
        count('read_records_written')
        if self.pending_seq is not None:
            count('residual_reads')
            old=self.operations[self.pending_seq]
            if type(old) is not EditResidual or old.phase!='NEED_READBACK' or old.required_view is None:
                raise StageFailure('pending residual invariant')
            count('normalized_view_comparisons')
            phase='MATCHED' if old.required_view==obs.view_bytes else 'MISMATCHED'
            # Single terminal transition retaining the actual exact read identity.
            self.operations[old.seq]=EditResidual(old.seq,old.op,phase,old.baseline,None,obs.seq,obs.digest)
            count('residual_terminal_writes')
            self.pending_seq=None
        self.version+=1

    def edit(self,seq,op,intent,count):
        # Advance only the unique pending state, never a terminal edit.
        if self.pending_seq is not None:
            count('residual_reads')
            old=self.operations[self.pending_seq]
            if type(old) is not EditResidual or old.phase!='NEED_READBACK':
                raise StageFailure('pending residual invariant')
            self.operations[old.seq]=EditResidual(old.seq,old.op,'INTERVENING_VISIBLE_EDIT',old.baseline)
            self.pending_seq=None
            count('residual_terminal_writes')
        count('baseline_availability_checks')
        if self.last_read is None or (self.last_edit is not None and self.last_edit>self.last_read):
            new=EditResidual(seq,op,'NO_BASELINE',None)
        else:
            count('baseline_observation_reads')
            baseline=self.reads[self.last_read]
            count('baseline_view_parse_bytes',len(baseline.view_bytes))
            count('baseline_view_parse_calls')
            target=json.loads(baseline.view_bytes)
            for edit in intent:
                if edit['kind']=='paragraph':
                    target['paragraphs'][edit['index']]=edit['value']
                else:
                    target['table'][edit['row']][edit['col']]=edit['value']
                count('intended_field_updates')
            required=canonical(target)
            count('derived_view_serialize_bytes',len(required))
            count('normalized_view_comparisons')
            if required==baseline.view_bytes:
                new=EditResidual(seq,op,'NO_DECLARED_CHANGE',baseline.seq)
            else:
                new=EditResidual(seq,op,'NEED_READBACK',baseline.seq,required)
                self.pending_seq=seq
        self.operations[seq]=new
        self.last_edit=seq
        self.version+=1
        count('residual_entries_written')

    def projection(self,count):
        maps=[];details=[];history=[]
        nread=0;nedit=0;nmatch=0;nmismatch=0;nunavailable=0
        for o in self.operations.values():
            count('map_entries_inspected')
            if type(o) is ReadObservation:
                row=dict(seq=o.seq,op='read',disposition='RETURNED',warrant='OBSERVED_AT_READ',
                    reason='NONE',baselineReadSeq=None,readbackSeq=o.seq,readbackDigest=o.digest)
                nread+=1
            else:
                count('residual_reads')
                row=o.map_row();nedit+=1
                if row['warrant']=='READBACK_MATCH':nmatch+=1
                elif row['warrant']=='READBACK_MISMATCH':nmismatch+=1
                else:nunavailable+=1
            maps.append(row);count('materialized_map_rows')
        for o in self.reads.values():
            count('read_observation_entries_inspected')
            view=json.loads(o.view_bytes)
            count('projection_view_parse_calls')
            count('projection_view_parse_bytes',len(o.view_bytes))
            details.append(dict(seq=o.seq,digest=o.digest,view=view))
            history.append(dict(seq=o.seq,digest=o.digest))
            count('materialized_detail_rows')
            count('materialized_history_rows')
        latest=None if self.last_read is None else dict(seq=self.last_read,digest=self.reads[self.last_read].digest)
        return dict(scope=self.path[0],path=self.path,map=maps,detail=details,history=history,
                    summary=dict(total=nread+nedit,reads=nread,edits=nedit,readbackMatch=nmatch,
                                 readbackMismatch=nmismatch,editUnavailable=nunavailable),
                    latestObserved=latest,physicalCurrent=dict(status='UNKNOWN',reason='NO_LIVE_CURRENT_OBSERVATION'))

class Subject:
    def __init__(self):
        self.block=None
        self.rev=0
        self.head=None
        self.header_bytes=None
        self.ledger=[] # exact canonical no-LF admitted envelope bytes
        self.path_state={p:PathState(p) for p in PATHS}
        self.sha_views={} # block-wide asserted SHA -> exact supplied canonical view
        self.scope_cache={} # path -> (scope version, projected value)
        self.failed=False
        self.phase='initialization'
        self.totals={}

    def count(self,name,n=1):
        if type(n) is not int or n<0:raise StageFailure('invalid counter')
        self.totals.setdefault(self.phase,Counter())[name]+=n

    def decode(self,raw):
        self.count('parse_calls')
        self.count('parse_input_bytes',len(raw))
        try:
            o=json.loads(raw.decode('ascii'),object_pairs_hook=unique_pairs,
                parse_float=bad_number,parse_constant=bad_number)
            encoded=canonical(o)
        except Reject:raise
        except (UnicodeError,ValueError,TypeError,RecursionError,OverflowError):
            raise Reject('INPUT_UNSUPPORTED')
        self.count('canonical_input_comparisons')
        self.count('canonical_input_serialize_bytes',len(encoded))
        need(encoded==raw)
        return o

    def hash(self,raw):
        self.count('hash_calls')
        self.count('hash_input_bytes',len(raw))
        return hashlib.sha256(raw).hexdigest()

    def now(self):return dict(revision=self.rev,digest=self.head)

    def rejection(self,reason='INPUT_UNSUPPORTED'):
        return dict(status='REJECTED',head=self.now(),reason=reason)

    def start(self,o,raw):
        need(exact(o,'schema','block','paths','policy') and o['schema']==SCHEMA and o['policy']==POLICY and
             type(o['block']) is str and o['block'] in BLOCKS and o['paths']==list(PATHS))
        self.block=o['block'];self.header_bytes=raw;self.head=self.hash(raw)
        self.count('authoritative_records_written')
        self.count('authoritative_bytes_written',len(raw))

    def validate_append(self,o):
        self.count('append_shape_checks')
        need(exact(o,'type','block','revision','parent','receipt','intent') and
             o['type']=='append' and o['block']==self.block and integer(o['revision'],1,APPEND_CAP[self.block]) and digest_ok(o['parent']))
        r=o['receipt']
        need(valid_receipt(r) and valid_intent(r['op'],o['intent']))
        self.count('append_identity_checks')
        need(o['revision']==self.rev+1 and r['seq']==o['revision']-1 and o['parent']==self.head)
        return r

    def append(self,o,raw):
        try:r=self.validate_append(o)
        except Reject:return self.rejection()
        view_bytes=None;sd=None;prior_view=None
        if r['op']=='read':
            view_bytes=canonical(r['returned']['view'])
            self.count('observed_view_serialize_calls')
            self.count('observed_view_serialize_bytes',len(view_bytes))
            sd=r['returned']['observed_sha256']
            self.count('sha_view_index_lookups')
            prior_view=self.sha_views.get(sd)
            if prior_view is not None:
                self.count('sha_view_consistency_comparisons')
                if prior_view!=view_bytes:
                    # No admitted advance or view/cache promotion. External controller
                    # retains offending input bytes and previously accepted raw prefix.
                    raise StageFailure('SHA_VIEW_CONFLICT')
        # All declared shape and global read integrity checks finished.
        path=r['path'];st=self.path_state[path]
        new_head=self.hash(raw)
        if r['op']=='read':
            st.read(ReadObservation(r['seq'],sd,view_bytes),self.count)
            if prior_view is None:
                self.sha_views[sd]=view_bytes;self.count('sha_view_index_writes')
        else:
            st.edit(r['seq'],r['op'],o['intent'],self.count)
        if path in self.scope_cache:
            del self.scope_cache[path];self.count('scope_cache_entries_evicted')
        self.ledger.append(raw);self.count('authoritative_records_written')
        self.count('authoritative_bytes_written',len(raw))
        self.rev=o['revision'];self.head=new_head
        return dict(status='ADMITTED',head=self.now())

    def query(self,o):
        # Complete exact query shape/identity before stale-handle evaluation.
        self.count('query_shape_checks')
        if not (exact(o,'type','block','handle','target','surface') and o['type']=='query' and
                o['block']==self.block and o['target']=='HEAD' and o['surface']=='all' and
                exact(o['handle'],'revision','digest') and integer(o['handle']['revision'],0,MAXREV) and digest_ok(o['handle']['digest'])):
            return self.rejection()
        self.count('query_head_checks')
        if o['handle']!=self.now():
            return self.rejection('STALE_HANDLE')
        value=[]
        for p in PATHS:
            st=self.path_state[p]
            self.count('scope_cache_lookups')
            cached=self.scope_cache.get(p)
            if cached is not None and cached[0]==st.version:
                self.count('scope_cache_hits')
                projected=cached[1]
            else:
                self.count('scope_cache_misses')
                projected=st.projection(self.count)
                self.scope_cache[p]=(st.version,projected)
                self.count('scope_cache_entries_written')
            value.append(projected)
        return dict(status='OK',head=self.now(),observed=self.now(),relation='HEAD',surface='all',value=value)

    def consume(self,transport):
        # Exactly one canonical ASCII JSON line. Invalid command after header
        # has typed rejection without changing accepted revision or cache.
        if self.failed:raise StageFailure('subject already stopped')
        self.phase='header' if self.block is None else 'request_parse'
        if type(transport) is not bytes:
            self.failed=True;raise StageFailure('transport must be bytes')
        self.count('transport_input_bytes',len(transport))
        self.count('transport_records')
        try:
            if not transport.endswith(b'\n') or b'\n' in transport[:-1]:
                raise Reject('INPUT_UNSUPPORTED')
            raw=transport[:-1]
            try:o=self.decode(raw)
            except Reject:
                if self.block is None:raise StageFailure('invalid header')
                self.phase='reject'
                answer=self.rejection()
            else:
                if self.block is None:
                    self.start(o,raw)
                    return None
                kind=o.get('type') if type(o) is dict else None
                self.phase='append' if kind=='append' else 'query' if kind=='query' else 'reject'
                if kind=='append':answer=self.append(o,raw)
                elif kind=='query':answer=self.query(o)
                else:answer=self.rejection()
            reply=wire(answer)
            self.count('response_serialize_bytes',len(reply))
            self.count('response_records')
            return reply
        except Reject:
            if self.block is None:
                self.failed=True;raise StageFailure('invalid header')
            self.phase='reject';reply=wire(self.rejection())
            self.count('response_serialize_bytes',len(reply));self.count('response_records')
            return reply
        except Exception:
            self.failed=True
            raise

    def counter_state(self):
        return {p:dict(c) for p,c in self.totals.items()}

    def retained_state_for_instrument(self):
        # Deterministic logical representation; not a Python allocation or RSS.
        def scope_repr(st):
            records=[]
            for o in st.operations.values():
                if type(o) is ReadObservation:
                    records.append(dict(seq=o.seq,digest=o.digest,view_ascii=o.view_bytes.decode('ascii')))
                else:
                    records.append(dict(seq=o.seq,op=o.op,phase=o.phase,baseline=o.baseline,
                        required_view_ascii=None if o.required_view is None else o.required_view.decode('ascii'),
                        linked_read=o.linked_read,linked_digest=o.linked_digest))
            return dict(path=st.path,version=st.version,operations=records,
                        read_index=list(st.reads),last_read=st.last_read,last_edit=st.last_edit,pending=st.pending_seq)
        return dict(authoritative_bytes=(0 if self.header_bytes is None else len(self.header_bytes))+sum(map(len,self.ledger)),
                    derived=dict(block=self.block,revision=self.rev,head=self.head,
                        scopes=[scope_repr(self.path_state[p]) for p in PATHS],
                        sha_views=[[k,v.decode('ascii')] for k,v in sorted(self.sha_views.items())],
                        scope_cache=[[p,v,copy.deepcopy(proj)] for p,(v,proj) in sorted(self.scope_cache.items())],
                        failed=self.failed))
