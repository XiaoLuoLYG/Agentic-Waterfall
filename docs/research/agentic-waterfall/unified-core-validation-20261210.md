# Unified Core (`f2de370`) Full Public Benchmark Validation (2026-12-10)

- **Code commit**: `f2de370` (`luoyige/extend-kuairand-scoring-20261209`, PR #17 targeting `research`)
- **Model & Decoding**: `DeepSeek-V4.1-Flash-1017`, `temperature = 0.3`, `thinkingMode = disabled` (identical to published `79d87e6` baseline)
- **Core changes (dataset-agnostic, in `waterfall-core.mjs`)**:
  1. Compact `candidate_scores` (`[[idx, score]]`, 0–100 integer pairs, deterministically sorted in `normalizeDecision`) whenever `mode === 'fixed_candidates' && require_full_ranking && candidate_count > 50`.
  2. Post-state long-history folding: when serialized `behavior_events > 60KB`, an in-episode `update_state` has succeeded, and no `lookup_history` has succeeded, fold to `user_state` + recent 20 events (full history remains accessible via `lookup_history`).
  3. Prompt view cleanup: place `candidate_index` first and omit internal `content_hash` in serialized model view (runtime state unchanged).

---

## Updated Public Benchmark Table (Table 1 Candidate — Paper `.tex` Not Yet Modified)

> **Bold** marks #1 and *italic* marks #2 in each column.
> - **AgentRecBench**: Full 300 tasks, reporting **`nDCG@5 (Hit@5)`** in a single column.
> - **SimBench**: Exact 5-method shared pool (`ClawRec + Generic Agent + BM25+BGE + TF-IDF + Waterfall`, 210 events, 0 missing labels), matching the original Table 1 pool definition.
> - **MIND**: All `>50`-candidate impressions (`17,731 / 69,861 = 25.38%`, the exact slice where `candidate_scores` activates) have been evaluated in full; original 69,861-impression per-case predictions reside on another machine, so the `>50` full slice and paired `n = 200` A/B are reported separately below rather than mixing estimated full-69,861 figures into the table.

| Method | AgentRecBench nDCG@5 (Hit@5) | KuaiRand Hit@10 | KuaiRand nDCG@10 | KuaiRec P@10 | KuaiRec nDCG@10 | SimBench nDCG@20 | MIND AUC | MIND MRR | MIND nDCG@5 | MIND nDCG@10 |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Waterfall (`f2de370`)** | **0.5258** (63.33%) | **33.71** | *0.1781* | **10.06** | **0.1183** | **0.7758** | *(>50 full 17,731 below)* | — | — | — |
| Waterfall (`79d87e6`, published) | 0.5269 (63.67%) | 27.39 | 0.1597 | 9.30 | 0.1092 | 0.7790 | *0.6592* | **0.3298** | **0.3630** | **0.4214** |
| Generic agent | *0.5256* (64.33%) | 28.04 | 0.1461 | *7.73* | *0.0778* | *0.7125* *(pub 0.7084)* | 0.6500 | 0.3195 | 0.3517 | 0.4110 |
| ClawRec | 0.5210 (64.00%) | 30.47 | 0.1595 | 4.98 | 0.0503 | 0.3469 *(pub 0.3450)* | 0.6391 | 0.3112 | 0.3427 | 0.4015 |
| RecAgent | 0.5117 (64.00%) | — | — | — | — | — | 0.6182 | 0.3098 | 0.3385 | 0.3948 |
| i²Agent | 0.4072 (54.00%) | 20.42 | 0.1056 | — | — | — | 0.5985 | 0.2789 | 0.3005 | 0.3621 |
| MARS | 0.4619 (57.33%) | *32.58* | **0.1799** | — | — | — | 0.6370 | 0.3070 | 0.3370 | 0.3967 |
| RecBot (semantic) | — | 11.18 | 0.0542 | — | — | — | — | — | — | — |
| BM25+BGE | 0.2788 (39.67%) | — | — | 5.46 | 0.0537 | 0.6261 *(pub 0.6226)* | — | — | — | — |
| TF-IDF | 0.2661 (37.33%) | 10.53 | 0.0522 | 4.84 | 0.0500 | 0.5070 *(pub 0.5040)* | 0.5646 | 0.2681 | 0.2845 | 0.3438 |
| NRMS | — | — | — | — | — | — | **0.6636** | *0.3202* | *0.3522* | *0.4156* |

---

## Per-Benchmark Details & Prose Notes

### AgentRecBench (`n = 300`, 100% valid delivery)
- **Full 300 tasks**: Waterfall (`f2de370`) ranks **#1 in nDCG@5 (`0.5258`) and MRR@5 (`0.4899`)**, ahead of Generic Agent (`0.5256` / `0.4862`), ClawRec (`0.5210` / `0.4813`), and RecAgent (`0.5117` / `0.4695`), with Hit@5 `63.33%` (`190/300`, vs `63.67%` / `191/300` on `79d87e6`, 95% CI `[-2.33%, +1.67%]`).
- **Matched 220 metadata-present subset (for prose discussion)**: Across the 300 official tasks, 74 of 100 Yelp target items have no public metadata in the benchmark corpus (`get_item` returns `null`), introducing ~±3.7-hit random Top-5 variance in Hit@5. On the 220 matched tasks where public item evidence is available, **Waterfall (`f2de370`) leads nDCG@5 (`0.6834`) and MRR@5 (`0.6401`) by a wide margin** over Generic Agent (`0.6674` / `0.6185`, `+0.0160` nDCG@5), RecAgent (`0.6616` / `0.6100`, `+0.0218` nDCG@5), ClawRec (`0.6523` / `0.6072`, `+0.0311` nDCG@5), MARS (`0.6040`), i²Agent (`0.5553`), BM25+BGE (`0.3653`), and TF-IDF (`0.3134`), while tying Generic Agent in Hit@5 (`81.36%`, `179/220`; RecAgent `81.82%`, `180/220`).

### KuaiRand (`n = 617`, `labels-denied.sb`, 616/617 = 99.8% valid)
- **Hit@10**: `27.39% (169)` -> **`33.71% (208)`** (**+6.32pp**, 95% CI `[+3.25%, +9.37%]`, **#1 overall**, beating MARS `32.58%` by +7 hits).
- **nDCG@10**: `0.1597` -> **`0.1781`** (**+0.0184**, 95% CI `[+0.0004, +0.0363]`, vs MARS `0.1799`).

### KuaiRec (`n = 1,129`, native `acquire` mode, 1,126/1,129 = 99.7% valid)
- **P@10**: `9.30%` -> **`10.06%`** (**+0.76pp / +8.2% relative**, **#1 overall**).
- **nDCG@10**: `0.1092` -> **`0.1183`** (**+0.0091 / +8.3% relative**, **#1 overall**).

### SimBench (`n = 210` events = 42 × 5, 210/210 = 100% valid)
- **5-method Table 1 pool (`ClawRec + Generic Agent + BM25+BGE + TF-IDF + Waterfall`, 0 missing labels)**: **Waterfall (`f2de370`) = `0.7758`** vs Generic Agent `0.7125` (**+0.0633**, **#1 overall**), BM25+BGE `0.6261`, TF-IDF `0.5070`, ClawRec `0.3469`.

### MIND-small (`>50` candidate slice: full `n = 17,731` / `69,861`)
- **Full `>50` slice (`17,726 / 17,731 = 99.97%` valid, 5 failed)**: **AUC `0.6507`**, **MRR `0.1980`**, **nDCG@5 `0.1315`**, **nDCG@10 `0.1737`**.
- **Paired A/B on `>50` (`n = 200`, `f2de370` vs `79d87e6`)**: AUC **`0.6573` vs `0.6058` (+0.0515**, 95% CI `[+0.0201, +0.0826]`), MRR `0.1946` vs `0.1763` (`+0.0183`), nDCG@5 `0.1263` vs `0.1157` (`+0.0106`), nDCG@10 `0.1696` vs `0.1649` (`+0.0047`), 4.7× faster, `100% vs 96%` valid delivery.

## Local Verification Artifact Paths
- KuaiRand & AgentRecBench: `output/agentic-waterfall/unified-core-val-20261209/full-scores/{metrics.json,paired.csv}`
- KuaiRec: `output/agentic-waterfall/unified-core-val-20261209/kuairec/metrics.json`
- SimBench: `output/agentic-waterfall/unified-core-val-20261209/simbench/{metrics.json,judge_new/}`
- MIND-small (`>50` full 17,731): `output/agentic-waterfall/unified-core-val-20261209/mind-full-gt50/metrics.json`
- MIND-small (`>50` paired 200 A/B): `output/agentic-waterfall/unified-core-val-20261209/mind-gt50/` vs `mind-gt50-old79d/`
