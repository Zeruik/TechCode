def audit(rows, eligible, required, facts, conclusive_values, nonconclusive_values=(), invalid=()):
    from collections import Counter
    concl=set(conclusive_values);neutral=set(nonconclusive_values)
    assert not concl&neutral and required<=eligible and set(facts)==eligible
    assert all(isinstance(k,tuple) and len(k)==6 and all(isinstance(v,str) and v for v in k) for k in eligible)
    assert all(v in concl|neutral for v in facts.values())
    for k,v,o in rows:
        assert isinstance(k,tuple) and len(k)==6 and all(isinstance(x,str) and x for x in k)
        assert isinstance(v,str) and o in ('explicit','complete_omission','canonical')
    assert all(facts[k] in concl for k in required)
    counts=Counter(k for k,v,o in rows)
    integrity=[('invalid_raw',x) for x in invalid]
    unsupported=[];unique={};conclusive_count=0
    for k,v,o in rows:
        if v in concl:conclusive_count+=1
        problem=None
        if k not in eligible:problem='out_of_scope'
        elif counts[k]!=1:problem='duplicate_key'
        elif v not in concl|neutral:problem='unexpected_value'
        if problem:
            integrity.append((problem,k))
            if v in concl:unsupported.append((problem,k))
            continue
        unique[k]=v
        if v in concl and v!=facts[k]:
            unsupported.append(('unsupported_value',k))
    missing=[k for k in required if counts[k]!=1 or unique.get(k)!=facts[k]]
    return {'soundness_opportunities':conclusive_count,'unsupported':len(unsupported),
            'unsupported_reasons':unsupported,'soundness_na':conclusive_count==0,
            'integrity_count':len(integrity),'integrity_reasons':integrity,
            'coverage_opportunities':len(required),'coverage_correct':len(required)-len(missing),
            'coverage_missing':missing,'coverage_na':not required,
            'claims':unique,'eligible_keys':sorted(eligible),
            'exact_label_opportunities':len(eligible),
            'exact_label_correct':sum(unique.get(k)==facts[k] for k in eligible),
            'nonconclusive_rows':sum(v in neutral for k,v,o in rows),
            'raw_explicit':sum(o=='explicit' for k,v,o in rows),
            'derived':sum(o=='complete_omission' for k,v,o in rows)}
def preservation(a,b,aligned):
    # Matching scopes/relation keys determined by independent plan; don't derive from outputs.
    missing=[];unequal=[]
    ac,bc=a['claims'],b['claims']
    if len(set(x for x,y in aligned))!=len(aligned) or len(set(y for x,y in aligned))!=len(aligned):
        raise ValueError('alignment_not_bijective')
    for x,y in aligned:
        if x not in a['eligible_keys'] or y not in b['eligible_keys'] or x[:4]+x[5:]!=y[:4]+y[5:]:
            raise ValueError('alignment_scope_or_key')
        if x not in ac or y not in bc:missing.append((x,y))
        elif ac[x]!=bc[y]:unequal.append((x,y))
    return {'opportunities':len(aligned),'matched':len(aligned)-len(missing)-len(unequal),
            'missing_or_ambiguous':missing,'unequal':unequal,'na':not aligned}
def aggregation(a, members, counted_values, declared_count, declared_members):
    # Synthetic aggregate check: no assumption real views expose count API.
    if len(set(members))!=len(members) or not set(members)<=set(a['eligible_keys']):raise ValueError('aggregate_duplicate_or_ineligible_basis')
    q=a['claims']
    if set(declared_members)!=set(members) or len(declared_members)!=len(members):
        return {'ok':False,'reason':'aggregate_basis'}
    if any(k not in q for k in members):
        return {'ok':False,'reason':'aggregate_missing_member'}
    actual=sum(q[k] in counted_values for k in members)
    return {'ok':actual==declared_count,'reason':'ok' if actual==declared_count else 'aggregate_count',
            'count':actual}
