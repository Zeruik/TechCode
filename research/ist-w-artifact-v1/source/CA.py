"""Transparent C public-block adapter proposal; no subject import, file IO, or semantics."""
class CBlockStop(RuntimeError):
    def __init__(self,cause,offending_raw,processed_prefix,reply_prefix,accepted_prefix,subject):
        self.actual_error_type=type(cause).__name__
        self.actual_error=str(cause)
        self.offending_raw=offending_raw
        self.processed_input_prefix=processed_prefix
        self.reply_prefix=reply_prefix
        self.accepted_header_and_append_prefix=accepted_prefix
        self.subject=subject
        super().__init__(str(cause))

def accepted_prefix(subject):
    # Exact actual source bytes retained by this C API, excluding queries/refusals.
    if subject.header_bytes is None:return b''
    return subject.header_bytes+b'\n'+b''.join(b+b'\n' for b in subject.ledger)

def run_block_with_subject(block_bytes,subject_type):
    # A fresh Subject per block. Preserve LF framing byte-for-byte, including
    # incomplete terminal line if malformed; never canonicalize or inject info.
    if type(block_bytes) is not bytes:raise TypeError('block input must be bytes')
    subject=subject_type()
    pieces=block_bytes.split(b'\n')
    records=[p+b'\n' for p in pieces[:-1]]
    if pieces[-1]:records.append(pieces[-1])
    processed=[];replies=[]
    if not records:
        raise CBlockStop(ValueError('missing header'),b'',b'',b'',accepted_prefix(subject),subject)
    for i,raw in enumerate(records):
        try:
            result=subject.consume(raw)
            if i==0:
                if result is not None:raise ValueError('unexpected reply to header')
            elif type(result) is not bytes:
                raise TypeError('unexpected nonbytes response')
        except Exception as e:
            # No retry and no artificial reply for hard STOP. Exact untouched
            # offending line and successfully processed input/replies retained.
            raise CBlockStop(e,raw,b''.join(processed),b''.join(replies),accepted_prefix(subject),subject) from e
        processed.append(raw)
        if result is not None:replies.append(result)
    return b''.join(replies),subject

def run_block(block_bytes,subject_type):
    # Common driver may call run_block_with_subject to inspect diagnostic
    # counters. Same input and actual reply bytes, no extra semantic transformation.
    return run_block_with_subject(block_bytes,subject_type)[0]
