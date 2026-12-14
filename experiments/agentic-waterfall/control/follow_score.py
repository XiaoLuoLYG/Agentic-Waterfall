"""Follow-up using three histories built by a local model. Read derived orders only."""
import argparse
import json
from pathlib import Path
from score import estimate, share


def outcome(row, gold, mode):
    """Measure one issue. Missing answers fail, never silently replaced by the reference."""
    current, pos, neg = (row[k] for k in ('current', 'positive', 'negative'))
    pairs = {(a['prior'], a['action']): a['ids'] for a in row['arms']}
    assert len(pairs) == len(row['arms']) == 4

    def choose(prior, action):
        if mode == 'model':
            return pairs[prior, action]
        if mode == 'classify':
            action = row['parsed'][action]
        elif mode != 'known':
            raise ValueError(mode)
        return {'hold': current, 'restore': row[prior]}.get(action, [])

    def labels(order):
        if not order:
            return []
        assert len(set(order)) == len(order) == 3 and all(1 <= i <= 6 for i in order)
        return [gold[row['keys'][i-1]] for i in order]

    def mixed(order):
        return len(set(labels(order))) == 2

    def moves(up, down, weighted=True):
        if not (up and down and current):
            return False
        f = share if weighted else sum
        return f(labels(up)) > f(labels(current)) > f(labels(down))

    h1, h2, u1, u2 = (choose(p, a) for a in ('hold', 'restore') for p in ('positive', 'negative'))
    ready = bool(current and pos and neg)
    keep = bool(current) and h1 == h2 == current
    preserve = bool(current) and set(h1) == set(h2) == set(current)
    two = mixed(current)
    valid = ready and two
    reverse = moves(u1, u2)
    joint = valid and keep and reverse
    exact = ready and u1 == pos and u2 == neg
    return dict(ready=ready, mixed=two, earlier_straddle=moves(pos, neg),
                held=keep, same_set=preserve, still_mixed=mixed(h1) and mixed(h2),
                reversed=reverse, exact=exact, joint=joint, joint_exact=joint and exact,
                joint_sets=valid and preserve and reverse,
                joint_sides=valid and mixed(h1) and mixed(h2) and reverse,
                joint_flat=valid and keep and moves(u1, u2, False),
                joint_if_mixed=joint if two else None)


def summarize(rows, gold):
    assert len(rows) == len({r['claim'] for r in rows}) == 59
    assert len({a['sha'] for r in rows for a in r['arms']}) == 236
    assert len({x for r in rows for x in r['source_hashes']}) == 177
    out = dict(issues=len(rows), initial_valid=sum(bool(r[k]) for r in rows
                                                   for k in ('positive', 'negative', 'current')),
               final_valid=sum(bool(a['ids']) for r in rows for a in r['arms']))
    values = {}
    for mode in ('model', 'classify', 'known'):
        issues = [outcome(row, gold, mode) for row in rows]
        values[mode] = issues
        out[mode] = {k: estimate([int(row[k]) for row in issues if row[k] is not None]) for k in issues[0]}
    out['classify_minus_model'] = {
        k: estimate([int(x[k])-int(y[k]) for x, y in zip(values['classify'], values['model'])
                     if x[k] is not None and y[k] is not None])
        for k in values['model'][0]
    }
    out['joint_discordant'] = {
        method: sum(int(l['joint'] and not r['joint']) for l, r in zip(values[method], values[other]))
        for method, other in [('classify', 'model'), ('model', 'classify')]
    }
    return out


def assemble(folder):
    def read(rel):
        return json.loads((folder/rel).read_bytes())
    first = read('build/branches.json')
    rows = read('follow/branches.json')
    routes = read('orders.json')['routes']
    assert len(rows) == len(first) == 59 and len(routes) == 6
    for j, (source, row) in enumerate(zip(first, rows)):
        assert source['claim'] == row['claim'] and source['keys'] == row['keys']
        earlier = {a['action']: a['ids'] for a in source['arms']}
        assert len(earlier) == 3
        for name in ('positive', 'negative', 'both'):
            assert earlier[name] == row['current' if name == 'both' else name]
        assert all(bool(a['ids']) == a['valid'] for a in source['arms'] + row['arms'])
        row['source_hashes'] = [a['sha'] for a in source['arms']]
        row['parsed'] = routes[j % 6]['decisions']
    (folder/'histories.json').write_text(json.dumps(rows, sort_keys=True))
    return summarize(rows, read('labels.json'))


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('folder', type=Path)
    print(json.dumps(assemble(cli.parse_args().folder), indent=2, allow_nan=False))
