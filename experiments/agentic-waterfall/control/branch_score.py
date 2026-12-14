"""Score only after all branch responses have been verified by the action executor."""
import argparse
import json
from pathlib import Path
from collections import Counter
from score import share, estimate


def measure(row, gold, mode):
    index={(arm['mode'], arm['prior'], arm['action']):arm for arm in row['arms']}
    assert len(index)==len(row['arms']) and len(index) in (10,14)
    def y(ids):
        return [gold[row['keys'][i-1]] for i in ids]
    def order(p,act):
        if mode=='guard':
            # Registered hold/restore only. A non-control intent would normally flow to ranking.
            # Here abstain, since the latest request was not recognized as a control edit.
            label=row['parsed'][act]
            return row[p if label=='restore' else 'current'] if label in ('restore','hold') else []
        if mode=='one_step':
            return row['current'] if act=='hold' else row[p]
        arm=index[mode, 'hidden' if mode=='current' else p,act]
        return arm['ids'] if arm['valid'] else []
    h1,h2,u1,u2=(order(p,a) for a in ('hold','restore') for p in ('positive','negative'))
    cur=row['current']
    both=0<sum(y(cur))<3
    valid=all([h1,h2,u1,u2])
    s=share(y(cur))
    direction=bool(u1 and u2 and share(y(u1))>s>share(y(u2)))
    keep=h1==h2==cur
    undo_slate=u1==row['positive'] and u2==row['negative']
    return dict(mixed=int(both),all_valid=int(valid),hold_order=int(keep),
                undo_exact=int(undo_slate),undo_direction=int(direction),
                paired=int(both and direction and keep),
                paired_exact=int(both and direction and keep and undo_slate),
                undo_unique=int(bool(u1 and u2 and u1!=u2)),
                undo_unweighted=int(bool(u1 and u2 and sum(y(u1))>sum(y(cur))>sum(y(u2)))),
                signed_span=share(y(u1))-share(y(u2)) if u1 and u2 else None)


def summarize(rows, gold):
    assert len(rows)==len(set(r['claim'] for r in rows))==24
    counts=Counter(a['mode'] for r in rows for a in r['arms'] if a['valid'])
    extended=all(len(row['arms'])==14 for row in rows)
    assert len({a['sha'] for r in rows for a in r['arms']})==(336 if extended else 240)
    out=dict(issues=len(rows),assigned={'current':48,'note':96,'dialogue':96},
             valid=dict(counts),paired_conditions={})
    if extended:out['assigned']['snapshot']=96
    by_mode={}
    modes=['dialogue','current','note','one_step']
    if extended:modes+=['snapshot','guard']
    for mode in modes:
        x=[measure(r,gold,mode) for r in rows]
        by_mode[mode]=x
        out['paired_conditions'][mode]={k:estimate([r[k] for r in x if r[k] is not None]) for k in x[0]}
    out['paired_differences']={}
    for baseline in (m for m in modes if m!='dialogue'):
        out['paired_differences'][baseline]={k:estimate([r[k]-b[k] for r,b in zip(by_mode['dialogue'],by_mode[baseline])])
            for k in ('paired','paired_exact','undo_direction','hold_order')}
    if extended:
        out['guard_minus_snapshot'] = {
            k:estimate([a[k]-b[k] for a,b in zip(by_mode['guard'],by_mode['snapshot'])])
            for k in ('paired','paired_exact','undo_direction','hold_order')}
        out['paired_if_mixed']={mode:estimate([r['paired'] for r in results if r['mixed']])
                                for mode,results in by_mode.items()}
    return out


if __name__=='__main__':
    args=argparse.ArgumentParser(description=__doc__)
    args.add_argument('folder',type=Path)
    opt=args.parse_args()
    def read(name):
        return json.loads((opt.folder/(name+'.json')).read_bytes())
    rows=read('branches')
    extra=opt.folder/'snapshot'/'branches.json'
    if extra.exists():
        ext=json.loads(extra.read_bytes())
        assert len(rows)==len(ext)==24
        templates=read('orders')['routes']
        for j,(r,a) in enumerate(zip(rows,ext)):
            assert all(r[k]==a[k] for k in ['claim','keys','current','positive','negative'])
            r['arms'].extend(a['arms'])
            r['parsed']=templates[j%len(templates)]['decisions']
        (opt.folder/'extended.json').write_text(json.dumps(rows,sort_keys=True))
    print(json.dumps(summarize(rows,read('labels')),indent=2,allow_nan=False))
