"""Classify constructed requests with a fixed NLI verbalizer. No labels passed to model."""
import argparse
import json
from pathlib import Path
from prepare import nli

HYPOTHESES = {
    'positive': 'The user wants arguments in favor of the proposal.',
    'negative': 'The user wants arguments against the proposal.',
    'both': 'The user wants to see both sides of the debate.',
    'restore': 'The user wants to undo the last change.',
    'hold': 'The user wants to keep the current setting unchanged.'
}


def predict(sentences, model):
    pairs = {(s, h) for s in sentences for h in HYPOTHESES.values()}
    logits = nli(model, pairs, 'cpu')
    output = {}
    for sentence in sorted(sentences):
        scores = {k: logits[sentence, h][1] - logits[sentence, h][0]
                  for k, h in HYPOTHESES.items()}
        output[sentence] = { 'prediction':max(scores, key=scores.get), 'scores':scores }
    return output


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--model', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    requests = json.loads(Path(__file__).with_name('requests.json').read_text())
    sentences = {v for row in requests for k, v in row.items() if k != 'family'}
    if len(sentences) != 5*len(requests):
        raise ValueError('Repeated request')
    result = predict(sentences, args.model)
    args.out.mkdir(exist_ok=True, parents=True)
    (args.out/'intents.json').write_text(json.dumps(result, indent=2, allow_nan=False))
