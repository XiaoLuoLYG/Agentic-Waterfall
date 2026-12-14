"""Post-hoc controls. No model calls. Score equivalently sized subsets of argument clusters."""
import argparse
import hashlib
import json
from collections import defaultdict
from pathlib import Path
import numpy as np
from score import mean, share, compare


def slates(items, scores):
    pos=sorted(items,key=lambda k:(-scores[k], k))
    neg=list(reversed(pos))
    left,right=(pos,neg) if abs(scores[pos[0]])>=abs(scores[neg[0]]) else (neg,pos)
    assert len(pos)>=3 and len(set(pos))==len(pos)
    return dict(positive=pos[:3],negative=neg[:3],both=[left[0],right[0],left[1]])


def endpoints(sl, gold):
    p,n,b=([gold[k] for k in sl[j]] for j in ('positive','negative','both'))
    return {'span':share(p)-share(n),'flat_span':mean(p)-mean(n),
            'set_churn':1-len(set(sl['positive']) & set(sl['negative']))/3,
            'coverage':int(0<sum(b)<3)}


def capacity(row, scores, vectors, gold, rng):
    """Match five slots. Retain the three strongest incumbent items and fill two slots."""
    keys=row['keys']
    index={k:i for i,k in enumerate(keys)}
    sim=vectors['similarity']
    relevance=vectors['relevance']
    outcomes=defaultdict(list)
    def log(policy,ids):
        assert len(set(ids))==len(ids)==5
        pred=slates(ids,scores)
        for k,v in endpoints(pred,gold).items():
            outcomes[policy+'/'+k].append(v)
        outcomes[policy+'/opportunity'].append(int(len({gold[k] for k in ids})>1))
    for prior in ('positive','negative'):
        ranked=sorted(keys,key=lambda k:(-scores[k],k),reverse=prior=='negative')
        base,rest=ranked[:3],ranked[3:]
        log('prior',ranked[:5])
        log('opposite',base+ranked[-2:])
        log('topical',base+sorted(rest,key=lambda k:(-relevance[index[k]],k))[:2])
        selected=base.copy()
        for _ in range(2):
            def mmr(k):
                j=index[k]
                return .5*relevance[j]-.5*max(sim[j][index[t]] for t in selected)
            selected.append(min((k for k in rest if k not in selected),key=lambda k:(-mmr(k),k)))
        log('mmr',selected)
        for _ in range(128):
            log('random_fill',base+[rest[i] for i in rng.choice(len(rest),2,replace=False)])
            log('random_pool',[keys[i] for i in rng.choice(len(keys),5,replace=False)])
    out={k:mean(x) for k,x in outcomes.items()}
    for k in ('coverage','span','flat_span','opportunity'):
        for m in ['prior','random_pool','random_fill','mmr','topical']:
            out[f'opposite-{m}/{k}']=out['opposite/'+k]-out[m+'/'+k]
        out['random_pool-prior/'+k]=out['random_pool/'+k]-out['prior/'+k]
    return out


def evaluate_reversal(row, routes, gold):
    """Both opposite histories must be recovered for the same current balanced slate.
    The conditional test uses the same fixed history orders for all methods.
    """
    s=row['slates']['full']
    pos,neg=s['positive'],s['negative']
    def frac(keys):return share([gold[k] for k in keys])
    out=defaultdict(list)
    for family in routes:
        branches=[a for a in family['actions'] if a['request']=='both']
        assert [x['prior'] for x in branches]==['positive','negative']
        for m in [*branches[0]['methods'], 'guess_previous']:
            triple=[b['methods']['stateless' if m=='guess_previous' else m] for b in branches]
            if m=='guess_previous':
                # Strong history-free control: on undo switch poles or guess support after a mix.
                if family['decisions']['restore']=='restore':
                    triple=[[a,h,'negative' if a=='positive' else 'positive'] for a,h,_ in triple]
            (a1,h1,u1),(a2,h2,u2)=([s[k] for k in t] for t in triple)
            hold_ok=a1==a2==h1==h2 and 0<sum(gold[k] for k in a1)<3
            # Requiring a strict improvement relative to the common held result
            # on both branches rules out a controller that does nothing.
            restored=hold_ok and u1==pos and u2==neg and frac(u1)>frac(a1)>frac(u2)
            out[m].append(float(restored))
    return {k:mean(x) for k,x in out.items()}


def build_similarity(dataset):
    from prepare import rows
    from sklearn.feature_extraction.text import TfidfVectorizer
    data=rows(dataset)
    text=[s for _,split,q,items in data if split=='train' for s in [q,*[x[1] for x in items]]]
    vec=TfidfVectorizer(ngram_range=(1,2),stop_words='english').fit(text)
    result={}
    for claim,split,q,items in data:
        if split!='test' or len(items)<=5:
            continue
        matrix=vec.transform([q]+[z[1] for z in items])
        sim=(matrix @ matrix.T).toarray()
        result[claim]=dict(keys=[i[0] for i in items],similarity=sim[1:,1:],relevance=sim[0,1:])
    return result


def main(folder,dataset):
    read=lambda n:json.loads((folder/(n+'.json')).read_bytes())
    raw=read('orders')
    features=read('features')
    vectors=build_similarity(dataset)
    scores={i['key']:i['logits'][1]-i['logits'][0] for r in features for i in r['items']}
    gold=read('labels')
    groups=defaultdict(list)
    families=defaultdict(list)
    for row in raw['orders']:
        keys=row['keys']
        if len(keys)<3:continue
        s=slates(keys,scores)
        assert all(s[k]==row['slates']['full'][k] for k in s)
        groups['whole'].append(endpoints(s,gold))
        groups['restore'].append(evaluate_reversal(row,raw['routes'],gold))
        for route in raw['routes']:
            families[route['family']].append(evaluate_reversal(row,[route],gold))
        if len(keys)>5:
            v=vectors[row['id']]
            assert keys==v['keys']
            seed=int(hashlib.sha256(('audit/'+row['id']).encode()).hexdigest()[:12],16)
            groups['capacity'].append(capacity(row,scores,v,gold,np.random.default_rng(seed)))
    return dict(summaries={k:compare(v) for k,v in groups.items()},
                families={k:{m:mean([i[m] for i in v]) for m in v[0]} for k,v in families.items()})


if __name__=='__main__':
    args=argparse.ArgumentParser(description=__doc__)
    args.add_argument('folder',type=Path)
    args.add_argument('dataset',type=Path)
    opt=args.parse_args()
    print(json.dumps(main(opt.folder,opt.dataset),indent=2,allow_nan=False))
