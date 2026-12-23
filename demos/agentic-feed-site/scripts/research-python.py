"""Author i2Agent, ClawRec packets and full hybrid ranking for live-returned items."""
import ast
import copy
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

MODEL_ATTEMPTS = 3


def ask_model(converted):
    print(json.dumps({'type': 'model_request', 'request': converted}, ensure_ascii=False), flush=True)
    response = json.loads(sys.stdin.readline())
    if response.get('type') != 'model_response':
        raise RuntimeError(response.get('error', 'Node model transport failed'))
    return response['value']


def corrected_request(request, previous, error):
    current = copy.deepcopy(request)
    messages = current.setdefault('messages', [])
    note = f'\nPrevious output was rejected: {error}. Previous output: {json.dumps(previous, ensure_ascii=False)}. Return a complete corrected response in the required format.'
    if messages:
        messages[0] = {**messages[0], 'content': f"{messages[0].get('content', '')}{note}"}
    else:
        messages.append({'role': 'user', 'content': note.strip()})
    return current


def i2agent_stage_error(value, schema, candidates):
    if not isinstance(value, dict) or any(key not in value for key in schema.get('required', [])):
        return 'model response missing required fields'
    for field in schema.get('required', []):
        expected = schema.get('properties', {}).get(field, {}).get('type')
        if expected == 'string' and not isinstance(value[field], str):
            return 'model response has invalid field type'
        if expected == 'array' and not isinstance(value[field], list):
            return 'model response has invalid field type'
    if 'rerank_list' in value:
        ranking = value['rerank_list']
        if not isinstance(ranking, list) or len(ranking) != len(candidates) or any(type(item) is not int for item in ranking) or set(ranking) != set(candidates):
            ints = [item for item in ranking if type(item) is int] if isinstance(ranking, list) else []
            missing = sorted(set(candidates) - set(ints))
            duplicate = sorted({item for item in ints if ints.count(item) > 1})
            unexpected = sorted(set(ints) - set(candidates))
            return f'invalid ranking; missing {missing}; duplicate {duplicate}; unexpected {unexpected}'
    return None


def recagent_indices(content):
    if not isinstance(content, str):
        return None
    match = re.search(r'\[.*\]', content, re.DOTALL)
    if not match:
        return None
    try:
        return ast.literal_eval(match.group())
    except (SyntaxError, ValueError):
        return None


def recagent_ranking_error(content, count):
    indices = recagent_indices(content)
    expected = set(range(1, count + 1))
    if not isinstance(indices, list) or any(type(index) is not int for index in indices) or set(indices[:count]) != expected or not set(indices[count:]) <= expected:
        return 'invalid RecAgent full candidate index permutation'
    return None


def main():
    root = Path(sys.argv[1]).resolve()
    request = json.loads(sys.stdin.readline())
    operation = request['operation']
    if operation == 'i2agent':
        sys.path.insert(0, str(root / 'i2agent'))
        from adapter import prepare_task, run_i2agent
        from live_smoke import convert_request
        task, mapping = prepare_task(request['history'], request['candidates'], request.get('contrast'), request['instruction'])
        candidates = task['pure_ranked_list']

        def model(source):
            converted = convert_request(source, rank_max_tokens=4096)
            schema = source['response_format']['json_schema']['schema']
            current, last = converted, None
            for attempt in range(MODEL_ATTEMPTS):
                last = ask_model(current)
                error = i2agent_stage_error(last, schema, candidates)
                if error is None:
                    return last
                if attempt == MODEL_ATTEMPTS - 1:
                    return last
                current = corrected_request(converted, last, error)
            return last

        result = run_i2agent(task, model)
        value = {**result, 'ordered_item_ids': [mapping[i] for i in result['ordered_indices']]}
    elif operation == 'packets':
        builder = root / 'clawrec/source-snapshot/clawrec-synthesizing-user-state/scripts/build_update_packets.py'
        records = request['records']
        if not isinstance(records, list):
            raise ValueError('packet records must be a list')
        result = subprocess.run([sys.executable, str(builder), '--input', '-'], input='\n'.join(json.dumps(row, ensure_ascii=False) for row in records), capture_output=True, text=True, timeout=60)
        if result.returncode:
            raise ValueError('author packet builder failed: ' + result.stderr[-2000:])
        value = {'packets': result.stdout, 'record_count': len(records)}
    elif operation == 'fixed':
        sys.path.insert(0, str(root / 'fixed-retrieval'))
        from retrieval import build_index, search, validate_catalog
        if request.get('index_path'):
            # Existing offline QA callers keep their separate explicit frozen-index contract.
            index = Path(request['index_path']).resolve()
            metadata = json.loads((index / 'index.json').read_text())
            known = {str(item['id']): item['text'] for item in metadata['catalog']}
            for item in request['catalog']:
                if known.get(item['id']) != item['title'] + '\n' + item['text']:
                    raise ValueError('fixed index does not match shared frozen catalog')
            value = search(index, request['query'], request['eligible_ids'], request['exclude_ids'], None)
        else:
            catalog = validate_catalog(request['catalog'])
            with tempfile.TemporaryDirectory(prefix='awf-live-hybrid-') as temporary:
                path = Path(temporary)
                catalog_file = path / 'catalog.json'
                catalog_file.write_text(json.dumps(catalog, ensure_ascii=False))
                build_index(catalog_file, path / 'index')
                value = search(path / 'index', request['query'])
                value['catalog_sha256'] = json.loads((path / 'index/index.json').read_text())['catalog_sha256']
                value['catalog_count'] = len(catalog)
    elif operation == 'tfidf':
        sys.path.insert(0, str(root / 'tfidf'))
        from tfidf_predict import fit_catalog, rank_candidates
        corpus = {}
        for item in request['corpus']:
            if not isinstance(item, dict) or not isinstance(item.get('id'), str) or not isinstance(item.get('text'), str):
                raise ValueError('invalid tfidf corpus item')
            corpus[item['id']] = item['text']
        history = request['history']
        candidate_ids = request['candidate_ids']
        if not isinstance(history, list) or any(not isinstance(text, str) for text in history) or not isinstance(candidate_ids, list):
            raise ValueError('invalid tfidf ranking input')
        order, nonzero = rank_candidates(fit_catalog(corpus), history, candidate_ids)
        value = {'ordered_item_ids': order, 'nonzero_candidates': nonzero}
    elif operation == 'recagent':
        sys.path.insert(0, str(root / 'recagent'))
        from mind import card, run_fixed_pool

        def model(source):
            current, last = source, None
            count = len(request['candidates'])
            for attempt in range(MODEL_ATTEMPTS):
                last = ask_model(current)
                error = recagent_ranking_error(last, count)
                if error is None:
                    return last
                if attempt == MODEL_ATTEMPTS - 1:
                    return last
                current = corrected_request(source, last, error)
            return last

        history = [card(item) for item in request['history']]
        cards = [card(item) for item in request['candidates']]
        value = run_fixed_pool(request['user_id'], history, cards, model, request.get('decision_id') or 'research')
    elif operation == 'search':
        # Retained for isolated offline tests; the live runner never requests this operation.
        sys.path.insert(0, str(root / 'simbench'))
        from catalog import FrozenCatalog
        value = FrozenCatalog(request['catalog']).search(request['source'], request['query'], request['limit'], request['as_of_ms'])
    else:
        raise ValueError('unsupported research Python operation')
    print(json.dumps({'type': 'result', 'value': value}, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print(json.dumps({'type': 'error', 'error': f'{type(error).__name__}: {error}'}, ensure_ascii=False), flush=True)
        raise SystemExit(1)
