"""Select one fixed public candidate pool. Held-out relevance labels are not read."""
import json
import sys
from pathlib import Path
import numpy as np
from retrieval import CatalogRetriever

ROOT = Path(__file__).resolve().parents[1]

def select_pool(request):
    data = np.load(ROOT/'data/processed/eligibility.npz')
    matches = np.flatnonzero(data['users'] == int(request['user_id']))
    if len(matches) != 1:
        raise ValueError('unknown_user')
    eligible = data['items'][data['observed'][matches[0]]]
    catalog = json.loads((ROOT/'data/processed/catalog.json').read_text())
    limit = int(request.get('limit', 100))
    if limit < 1 or limit > 100:
        raise ValueError('invalid_limit')
    found = CatalogRetriever(catalog).acquire(request.get('query') or '', eligible, limit=limit, mode='search', exclude=request.get('exclude') or [])
    metadata_path = ROOT/'data/processed/public-content-metadata.json'
    metadata = json.loads(metadata_path.read_text()).get('items', {}) if metadata_path.exists() else {}
    items = []
    for row in sorted(found['items'], key=lambda item: int(item['id'])):
        item = {'id': str(row['id']), 'title': row.get('title') or '', 'category': row.get('category') or '', 'text': row.get('text') or ''}
        duration = metadata.get(item['id'], {}).get('duration_ms')
        if duration is not None:
            item['duration_ms'] = duration
        items.append(item)
    return {'items': items}

if __name__ == '__main__':
    json.dump(select_pool(json.load(sys.stdin)), sys.stdout, ensure_ascii=False)
