"""Produce local numeric features and a separate label file for a Perspectrum stress test.

No network. Only load a local, pinned safetensors model. No dataset text in outputs.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path

FILES = {
    'dataset_split': '5ba5296f6e5956c44a2fd014b15a3f7c10b9a253451162932acaf217f20cd7da',
    'perspective_pool': 'd4d4e78c4777ea971d26546a8819aa9e02c5a68ffff45e10b40ca0cb91b43ae4',
    'perspectrum_with_answers': '39d0391d26ebe21efb1cc3162abcc3c4212d2eadfb07514129c3015d6f6ae1f1',
}
WEIGHTS = 'ebc79588dd73ccfb6a3f6078519cfbf512c5305384c5ea1845bc71cd32216e86'


def sha(path):
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def read(root, key):
    p = root / (key + '_v1.0.json')
    if sha(p) != FILES[key]:
        raise ValueError(f'Unexpected data revision for {key}')
    return json.loads(p.read_bytes())


def rows(path):
    split = read(path, 'dataset_split')
    texts = {o['pId']: o['text'] for o in read(path, 'perspective_pool')}
    output = []
    for c in read(path, 'perspectrum_with_answers'):
        cid = str(c['cId'])
        items = []
        # Exactly one representative per annotated argument cluster.
        for group in c['perspectives']:
            pid = group['pids'][0]
            key = hashlib.sha256(f'control-1/{cid}/{pid}'.encode()).hexdigest()[:16]
            items.append((key, texts[pid], {'SUPPORT': 1, 'UNDERMINE': 0}[group['stance_label_3']]))
        if len(set(key for key, _, _ in items)) != len(items):
            raise ValueError('duplicate representative')
        output.append((cid, split[cid], c['text'], sorted(items)))
    return output


def nli(path, pairs, device):
    os.environ.update(HF_HUB_OFFLINE='1', TOKENIZERS_PARALLELISM='false')
    import torch
    from transformers import AutoModelForSequenceClassification, AutoTokenizer
    if sha(path / 'model.safetensors') != WEIGHTS:
        raise ValueError('Unexpected NLI checkpoint')
    torch.set_num_threads(5)
    tok = AutoTokenizer.from_pretrained(path, local_files_only=True)
    net = AutoModelForSequenceClassification.from_pretrained(
        path, local_files_only=True, use_safetensors=True).to(device).eval()
    assert net.config.id2label == {0: 'contradiction', 1: 'entailment', 2: 'neutral'}
    order = sorted(pairs, key=lambda x: (len(x[0])+len(x[1]), x))
    out = {}
    with torch.inference_mode():
        for i in range(0, len(order), 24):
            batch = order[i:i+24]
            encoded = tok([a for a, _ in batch], [b for _, b in batch],
                          max_length=160, truncation=True, padding=True, return_tensors='pt')
            pred = net(**encoded.to(device)).logits.cpu()
            assert torch.isfinite(pred).all()
            out.update(zip(batch, pred.tolist()))
            if i % 1200 == 0:
                print(i, 'of', len(order), flush=True)
    return out


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('dataset', 'model', 'out'):
        parser.add_argument('--'+name, type=Path, required=True)
    parser.add_argument('--device', choices=['cpu','mps','cuda'], default='cpu')
    a = parser.parse_args()
    source = rows(a.dataset)
    # The perspective is the premise. Claims are hypotheses. No labels enter the encoder.
    pairs = {(text, q) for _, _, q, items in source for _, text, _ in items}
    scores = nli(a.model, pairs, a.device)
    a.out.mkdir(exist_ok=True, parents=True)
    labels, features = {}, []
    for cid, split, q, items in source:
        x = []
        for key, text, label in items:
            labels[key] = label
            x.append({'key':key,'logits':scores[text,q]})
        features.append({'claim':cid, 'split':split, 'items':x})
    for name, result in [('labels', labels), ('features', features)]:
        path = a.out / (name+'.json')
        path.write_text(json.dumps(result, allow_nan=False, sort_keys=True))
        print(path.name, len(result), sha(path))


if __name__ == '__main__':
    main()
