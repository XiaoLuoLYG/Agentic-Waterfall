"""Greedy local MLX evaluation only. Opens prompt files, never stance labels or a service."""
import argparse
import json
import os
from pathlib import Path
import time
from prepare import sha

PIN='2a73c6c248601ab904e035548abd8e6abb65ea27dcb5f342fb0a8910eb44173f'


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder',type=Path)
    parser.add_argument('model',type=Path)
    stage=parser.add_mutually_exclusive_group()
    for flag in ['--snapshot','--build','--follow']:
        stage.add_argument(flag,action='store_true')
    args=parser.parse_args()
    size=8 if args.snapshot else 10
    count=96 if args.snapshot else 240
    if args.build:
        count=177
    if args.follow:
        count=236
    for stage in ('snapshot','build','follow'):
        if getattr(args,stage):
            args.folder=args.folder/stage
    if sha(args.model/'model.safetensors')!=PIN:
        raise ValueError('Wrong MLX weights')
    os.environ.update(HF_HUB_OFFLINE='1',TRANSFORMERS_OFFLINE='1',TOKENIZERS_PARALLELISM='false')
    import mlx.core as mx
    import mlx_lm
    from mlx_lm.generate import batch_generate
    from mlx_lm.models.cache import make_prompt_cache
    model,tok=mlx_lm.load(str(args.model))
    rows=[json.loads(line) for line in (args.folder/'prompts.jsonl').read_text().splitlines()]
    tokens=[list(tok.apply_chat_template(r['messages'],tokenize=True,add_generation_prompt=True)) for r in rows]
    if len(tokens)!=count or len({r['sha'] for r in rows})!=count:
        raise ValueError('Unexpected schedule')
    n=next(i for i,vs in enumerate(zip(*tokens)) if len(set(vs))>1)
    n=min(n,2717)
    # Share only the exact, immutable, common prefix. Each suffix has its own cache.
    prefix=make_prompt_cache(model)
    for i in range(0,n,512):
        model(mx.array([tokens[0][i:min(n,i+512)]]),cache=prefix)
        mx.eval([k.state for k in prefix])
    total=sum(map(len,tokens))
    print('MLX',mlx_lm.__version__,'prefix',n,'total',total,flush=True)
    offsets=[c.offset for c in prefix]
    assert set(offsets)=={n}
    path=args.folder/'responses.jsonl'
    previous=[json.loads(x) for x in path.read_text().splitlines()] if path.exists() else []
    assert (len(previous)%size==0 or len(previous)==count) and [x['sha'] for x in previous]==[x['sha'] for x in rows[:len(previous)]]
    for j in range(len(previous),len(rows),size):
        jobs=tokens[j:j+size]
        start=time.monotonic()
        caches=[]
        for _ in jobs:
            k=make_prompt_cache(model)
            for dst,src in zip(k,prefix):
                dst.state=src.state
            assert [c.offset for c in k]==offsets
            caches.append(k)
        assert all(t[:n]==tokens[0][:n] for t in jobs)
        out=batch_generate(model,tok,[p[n:] for p in jobs],prompt_caches=caches,
                           max_tokens=160,return_token_ids=True,prefill_batch_size=size//2,
                           completion_batch_size=10,prefill_step_size=512)
        elapsed=time.monotonic()-start
        assert len(out.texts)==len(out.token_ids)==len(jobs) and [c.offset for c in prefix]==offsets
        part=[]
        for r,t,content,ids in zip(rows[j:j+size],jobs,out.texts,out.token_ids):
            part.append(dict(sha=r['sha'],input=len(t),prefix=n,generated=len(ids),
                             finish_reason='length' if len(ids)>=160 else 'stop',content=content))
        with path.open('a') as f:
            for x in part:f.write(json.dumps(x)+'\n')
        print(j+len(jobs), 'seconds', round(elapsed,2), 'output tokens',sum(i['generated'] for i in part),flush=True)


if __name__=='__main__':
    main()
