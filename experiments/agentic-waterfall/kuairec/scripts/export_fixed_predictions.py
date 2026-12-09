"""Turn KuaiRand-style KuaiRec episodes into the top-10 prediction file."""
import argparse
import json
from pathlib import Path

def row_for(payload):
    result = payload['result']
    observation = payload['input']['observation']
    ranked = [str(item) for item in result.get('ordered_item_ids') or []]
    acquired = [str(item['id']) for item in observation['environment'].get('candidate_pool') or []]
    return {
        'user_id': int(observation['user_id']),
        'method': 'kuairand_candidate_scores_bm25_pool',
        'status': result.get('status') or 'failed',
        'acquisition_required': True,
        'ordered_item_ids': ranked[:10],
        'acquired_item_ids': acquired,
        'error': result.get('error'),
        'continuation_error': result.get('continuation_error'),
        'action_failures': result.get('action_failures') or [],
    }

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--results', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    files = sorted(args.results.glob('*.json'))
    if not files:
        raise SystemExit('no result files')
    rows = [row_for(json.loads(path.read_text())) for path in files]
    if len({row['user_id'] for row in rows}) != len(rows):
        raise SystemExit('duplicate user output')
    args.output.write_text(''.join(json.dumps(row, ensure_ascii=False) + '\n' for row in rows))
    print(json.dumps({'users': len(rows), 'submitted': sum(row['status'] == 'submitted' for row in rows), 'output': str(args.output)}))

if __name__ == '__main__':
    main()
