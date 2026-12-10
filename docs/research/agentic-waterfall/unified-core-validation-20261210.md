# Unified Core (`f2de370`) Full Public Benchmark Validation (2026-12-10)

- **Code commit**: `f2de370` (`luoyige/extend-kuairand-scoring-20261209`, PR #17)
- **Model & Decoding**: `DeepSeek-V4.1-Flash-1017`, `temperature = 0.3`, `thinkingMode = disabled` (identical to published `79d87e6` baseline)
- **Core changes (dataset-agnostic, in `waterfall-core.mjs`)**:
  1. Compact `candidate_scores` (`[[idx, score]]`, 0–100 integer pairs, deterministically sorted in `normalizeDecision`) whenever `mode === 'fixed_candidates' && require_full_ranking && candidate_count > 50`.
  2. Post-state long-history folding: when serialized `behavior_events > 60KB`, an in-episode `update_state` has succeeded, and no `lookup_history` has succeeded, fold to `user_state` + recent 20 events (full history remains accessible via `lookup_history`).
  3. Prompt view cleanup: place `candidate_index` first and omit internal `content_hash` in serialized model view (runtime state unchanged).

## Full Benchmark Results (`f2de370` vs Published `79d87e6`)

| Benchmark | Slice / Sample | Valid Delivery | Published `79d87e6` | Unified Core `f2de370` | Delta / Rank |
| :--- | :--- | ---: | :--- | :--- | :--- |
| **KuaiRand** | Full (`n = 617`, `labels-denied.sb`) | 616 / 617 (99.8%) | Hit@10 `27.39%` (169) / nDCG@10 `0.1597` | **Hit@10 `33.71%` (208)** / **nDCG@10 `0.1781`** | **+6.32pp** (95% CI `[+3.25%, +9.37%]`), **#1 Hit@10** (beats MARS `32.58%`) |
| **KuaiRec** | Full (`n = 1,129`, native `acquire`) | 1,126 / 1,129 (99.7%) | P@10 `9.30%` / nDCG@10 `0.1092` | **P@10 `10.06%`** / **nDCG@10 `0.1183`** | **+0.76pp P@10 / +0.0091 nDCG@10**, **#1 overall** |
| **SimBench** | Full (`n = 210` events = 42 × 5) | 210 / 210 (100%) | 4-way: — / 5-way: `0.7790` / Paired: `0.7857` | **4-way: `0.7917`** / **Paired: `0.7766`** | **#1 overall** (+0.0638 over Generic Agent `0.7279` in 4-way; +0.0621 in paired) |
| **AgentRecBench** | Full (`n = 300`; 220 matched) | 300 / 300 (100%) | Hit@5 `63.67%` (191) / nDCG@5 `0.5269` | Hit@5 `63.33%` (190) / **nDCG@5 `0.5258`** | -0.33pp Hit@5 (CI `[-2.33%, +1.67%]`, matched exact tie `81.36%`), **#1 nDCG@5** |
| **MIND-small (`>50` cand)** | Full `>50` slice (`n = 17,731` / 69,861) | 17,726 / 17,731 (99.97%) | — *(paired `n = 200` on `>50`: AUC `0.6058`, MRR `0.1763`, nDCG@5 `0.1157`, nDCG@10 `0.1649`)* | **AUC `0.6507`** / **MRR `0.1980`** / **nDCG@5 `0.1315`** / **nDCG@10 `0.1737`** *(paired `n = 200`: AUC `0.6573`)* | Paired `>50` (`n = 200`): **AUC +0.0515** (`[+0.0201, +0.0826]`), 4.7× faster |

## Local Verification Artifact Paths
- KuaiRand & AgentRecBench: `output/agentic-waterfall/unified-core-val-20261209/full-scores/metrics.json`
- KuaiRec: `output/agentic-waterfall/unified-core-val-20261209/kuairec/metrics.json`
- SimBench: `output/agentic-waterfall/unified-core-val-20261209/simbench/metrics.json`
- MIND-small (`>50` full 17,731): `output/agentic-waterfall/unified-core-val-20261209/mind-full-gt50/metrics.json`
- MIND-small (`>50` paired 200 A/B): `output/agentic-waterfall/unified-core-val-20261209/mind-gt50/` vs `mind-gt50-old79d/`
