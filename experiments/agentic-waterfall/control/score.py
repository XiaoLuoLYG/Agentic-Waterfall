"""Score immutable ordered slates against withheld human stance annotations.
All inference is across issues, not generated prompts, cards or simulated people.
"""
import argparse
import hashlib
import json
import math
from collections import Counter, defaultdict
from pathlib import Path
import numpy as np

WEIGHT = [1 / math.log2(i + 2) for i in range(3)]
TARGET = {'positive': 1., 'negative': 0., 'both': .5}


def entropy(x):
    return -sum(t*math.log2(t) for t in (x, 1-x) if 0 < t < 1)


def js(p, q):
    return entropy((p+q)/2) - (entropy(p)+entropy(q))/2


def share(labels):
    if len(labels) != 3 or not set(labels) <= {0, 1}:
        raise ValueError('bad slate')
    return sum(x*w for x,w in zip(labels,WEIGHT))/sum(WEIGHT)


def mean(xs):
    return sum(xs)/len(xs)


def estimate(xs):
    n=len(xs)
    if not n:
        return {'issues':0}
    x=np.asarray(xs, dtype=float)
    rng=np.random.default_rng(20261215)
    draws=np.concatenate([x[rng.integers(0,n,(250,n))].mean(1) for _ in range(40)])
    return dict(issues=n,mean=float(x.mean()),ci95=None if np.ptp(x) < 1e-12 else np.quantile(draws,[.025,.975]).tolist())


def evaluate(row, routes, gold, mode):
    labels=[gold[key] for key in row['keys']]
    n=len(labels)
    result=defaultdict(list)
    if n<3:
        return {}
    def metric(m,k,x):
        result[m+'/'+k].append(float(x))
    for direction in ['positive','negative']:
        cards=set(row['keys']) if mode=='full' else set(row['pools'][direction])
        y=[gold[key] for key in cards]
        metric('oracle','span',share(sorted(y,reverse=True)[:3])-share(sorted(y)[:3]))
        metric('oracle','both',min(y)!=max(y))
    for f in routes:
        for route in f['actions']:
            prior,request=route['prior'],route['request']
            slates=row['slates'][prior if mode=='cap' else 'full']
            for method,(act,hold,undo) in route['methods'].items():
                ids=slates[act]
                assert len(ids)==len(set(ids))==3 and set(ids)<=set(row['keys'])
                y=[gold[key] for key in ids]
                s=share(y)
                metric(method,request+'_share',s)
                metric(method,'js',js(s,TARGET[request]))
                if request=='both':
                    metric(method,'both',0<sum(y)<3)
                else:
                    metric(method,'focus',s if request=='positive' else 1-s)
                # Compare with BOTH intended orders. Conditioning is common across methods.
                change=slates[request]!=slates[prior]
                if request=='both':
                    # Does the displayed pair actually contain opposing human-coded arguments?
                    # Does undo recover the earlier list while hold maintains the expansion?
                    before=slates[prior]
                    initial=[gold[key] for key in before]
                    h=[gold[key] for key in slates[hold]]
                    rest=slates[undo]
                    if min(initial)==max(initial):
                        metric(method,'repaired',0<sum(y)<3)
                        metric(method,'repaired_and_restored',0<sum(y)<3 and 0<sum(h)<3 and rest==before)

                if change:
                    metric(method,'joint',slates[hold]==slates[request] and slates[undo]==slates[prior])
                    metric(method,'undo',slates[undo]==slates[prior])
                    metric(method,'hold',slates[hold]==slates[request])
    values={k:mean(x) for k,x in result.items()}
    for key in list(values):
        if key.endswith('/positive_share'):
            values[key.split('/')[0]+'/span']=values[key]-values[key.replace('positive_share','negative_share')]
    return values


def compare(rows):
    if not rows:
        return {}
    # Some questions have no distinct hold/undo intervention.
    keys=set.union(*(set(r) for r in rows))
    return {k:estimate([r[k] for r in rows if k in r]) for k in sorted(keys)}


def analyze(folder):
    def read(name):
        return json.loads((folder/(name+'.json')).read_bytes())
    raw=read('orders')
    features=read('features')
    ref={r['claim']:r['items'] for r in features if r['split']=='test'}
    assert len(raw['orders'])==len(ref)==len(set(x['id'] for x in raw['orders']))
    gold=read('labels')
    assert set(gold.values())=={0,1}
    totals=Counter()
    groups=defaultdict(list)
    confusion=defaultdict(Counter)
    predictions=defaultdict(Counter)
    for f in raw['routes']:
        for k,v in f['decisions'].items():
            confusion[k][v]+=1
            predictions[f['family']]['correct']+=int(k==v)
            predictions[f['family']]['total']+=1
    for row in raw['orders']:
        items=ref[row['id']]
        assert row['keys']==[x['key'] for x in items]
        labels=[gold[x['key']] for x in items]
        for x,y in zip(items,labels):
            totals['agreement']+=int((x['logits'][1]>x['logits'][0])==y)
            totals['arguments']+=1
        n=len(items)
        totals['assigned']+=1
        if n<3:
            totals['too_short']+=1
            continue
        totals['eligible']+=1
        smaller=min(sum(labels),n-sum(labels))
        totals['one_sided']+=int(smaller==0)
        full=evaluate(row,raw['routes'],gold,'full')
        cap=evaluate(row,raw['routes'],gold,'cap')
        groups['all'].append(full)
        if smaller>0:
            groups['two_sided'].append(full)
        if smaller>=2:
            groups['two_per_side'].append(full)
        if n>5:
            groups['more_than_five'].append(full)
            groups['prior_cap_five'].append(cap)
            groups['full_minus_cap'].append({k:full[k]-cap[k] for k in full.keys() & cap.keys() if k.split('/')[1] in {'span','both','js','focus'}})
        groups['paired'].append({
            'buttons-language/span': full['buttons/span']-full['language/span'],
            'buttons-language/both': full['buttons/both']-full['language/both'],
            'language-stateless/joint': full['language/joint']-full['stateless/joint'],
            'language-prior/js': full['language/js']-full['prior/js'],
            'language-balanced/js':full['language/js']-full['balanced/js']})
    return dict(scope='Constructed English controls on a fixed, same-claim pool. No human choices.',
                orders_sha256=hashlib.sha256((folder/'orders.json').read_bytes()).hexdigest(),
                counts=totals, scripted_executions=raw['executions'], intents=confusion, family=predictions,
                summaries={k:compare(v) for k,v in groups.items()})


if __name__=='__main__':
    args=argparse.ArgumentParser(description=__doc__)
    args.add_argument('folder',type=Path)
    opt=args.parse_args()
    print(json.dumps(analyze(opt.folder),indent=2,allow_nan=False))
