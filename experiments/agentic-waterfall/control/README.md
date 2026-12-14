# Can a feed change direction and undo an edit?

This is a fixed-candidate diagnostic for the Waterfall executor. It uses constructed requests and human annotations of argument stance from [Perspectrum](https://aclanthology.org/N19-1053/). No responses from Waterfall participants are included. Read [PROTOCOL.md](PROTOCOL.md) for what the controls do and do not test.

## Inputs

Use a private working directory **outside** the checkout. The commands below assume the repository root as the current directory and that the following paths are set.

* `DATA` is the `data/dataset` directory of [CogComp/perspectrum, revision b42c27b](https://github.com/CogComp/perspectrum/tree/b42c27b85f20f2a35c0a0895698fa242ccf160ab/data/dataset). See the [dataset license](https://github.com/CogComp/perspectrum/blob/b42c27b85f20f2a35c0a0895698fa242ccf160ab/data/dataset/license.txt). The code checks the split, representative texts and annotation file by SHA-256.
* `NLI` holds the tokenizer, config and safetensors weights for [cross-encoder/nli-deberta-v3-small](https://huggingface.co/cross-encoder/nli-deberta-v3-small/tree/fa2804872c3b4bd748f38c0185cc85775361e735).
* `OUT` is an empty local output folder. Do not mix artifacts from different model, code or data revisions. Model input and output files contain source text. Keep them out of commits.

## Run

Reference environment: Node 22.22, Python 3.11 for encoding with PyTorch 2.5.1, Transformers 4.49 and SentencePiece. Scoring uses NumPy 1.26 and scikit-learn 1.6.1. All model calls are local. Scripts do not download dependencies or send prompts.

```sh
C=experiments/agentic-waterfall/control
mkdir -p "$OUT"
python -B "$C/prepare.py" --model "$NLI" --dataset "$DATA" --out "$OUT"
python -B "$C/intents.py" --model "$NLI" --out "$OUT"
node "$C/replay.mjs" "$OUT"
python -B "$C/score.py" "$OUT" > "$OUT/results.json"
python -B "$C/sensitivity.py" "$OUT" "$DATA" > "$OUT/sensitivity.json"
```

`prepare.py` chooses one argument per annotated cluster, uses the argument as a premise and the claim as a hypothesis, and separates model logits from gold labels. `intents.py` independently scores the 30 strings in `requests.json`. `replay.mjs` constructs each distinct order using the executor's scripted callback and maps the six wording families onto them. Its hash is printed before scoring. The six phrasings per action are fixtures shared by every claim, not independent samples of language use.

`score.py` reports both stances present on a balance request, signed change in weighted support share across opposing requests, and rank-sensitive divergence from each requested distribution. An upper bound uses only eligible items. The single-history `joint` statistic can reward guessing the prior. Use the stricter two-history reversal test in `sensitivity.py` to rule this out. It requires identical mixed slates under the two histories, both holds unchanged, both previous orders restored, and strictly opposite changes in gold-weighted exposure. Its rate can factor into parser and stance-order performance. A successful scripted restore is not a measurement of a generative model's memory.

The post-hoc equal-capacity test keeps the first three results from a prior direction and adds two by continuing that direction, selecting the opposite extreme, choosing randomly, using lexical similarity or using maximal marginal relevance. The five-random control discards all three. Each rule can inspect the complete within-claim inventory. The probe does not establish a saving in search calls.

## Optional local generative probe

This is a separate single-decision experiment, with no paid provider or network calls. It uses a different model from the original hosted runs. On Apple silicon install `mlx-lm==0.32.2` in a separate environment, set `MLX_PYTHON` to that interpreter and `LM` to a local copy of [Qwen3-4B-Instruct-2507, MLX 4-bit](https://huggingface.co/mlx-community/Qwen3-4B-Instruct-2507-4bit/tree/50d427756c6b1b2fe0c0a10f67fbda1fc8e82c1b). Use the same `OUT` directory as above.

```sh
node "$C/branch.mjs" capture "$OUT" "$DATA"
"$MLX_PYTHON" -B "$C/local_branch.py" "$OUT" "$LM"
node "$C/branch.mjs" verify "$OUT" "$DATA"
python -B "$C/branch_score.py" "$OUT" > "$OUT/generative.json"
```

The first 24 eligible claims in deterministic hash order receive six candidates each. Each of six wording families appears four times. Two initial directions converge on the same externally assigned display. Only the subsequent hold and undo requests are generated through the controller. It receives the earlier instruction, no earlier direction, or a short note stating the direction. Each mode uses the same fixed item order and one 160-token greedy generation. The no-history condition is identical across both priors, so each prompt is generated once. The capture step records the exact model requests. The verification step hashes them again and passes answers through the unchanged action validator. Incomplete orders fail the main joint outcome. A paired test requires both holds to keep the shared mixed list in order and both undo branches to move support strictly in their respective directions. Exact restoration is reported separately. A one-step deterministic lookup is included as a non-generative reference. The task tests access to a supplied history, not whether an agent can construct its own state over time.

### Same-order comparison and model-generated histories

The optional follow-ups require the preparation step above. The snapshot comparison also requires the first 240 pilot answers. Use an empty directory for each new stage. Each command checks the expected number of requests. The local decoder resumes only at a complete batch boundary and checks the previous input digests.

```sh
for stage in snapshot build follow
do
  mkdir -p "$OUT/$stage"
  node "$C/branch.mjs" capture "$OUT" "$DATA" --"$stage" || exit 1
  "$MLX_PYTHON" -B "$C/local_branch.py" "$OUT" "$LM" --"$stage" || exit 1
  node "$C/branch.mjs" verify "$OUT" "$DATA" --"$stage" || exit 1
done
python -B "$C/branch_score.py" "$OUT" > "$OUT/generative.json"
node "$C/audit.mjs" "$OUT"
python -B "$C/follow_score.py" "$OUT" > "$OUT/follow.json"
```

The audit recomputes all request digests, checks row order against responses and actions, verifies intent routing and case separation, and counts exact single-action submissions. Use a fresh output directory for a different configuration. Snapshot adds the saved earlier order to the previous request on the 24 pilot issues. Build generates three lists from scratch for each of the other 59 eligible issues. Follow uses the verified lists as history. It runs each of the four possible branches of that issue. The two rules operate on the same recorded orders. One classifies the final text and abstains on an unrecognized action. The other receives the intended action. No test-time content labels enter either policy. See the protocol for denominators and counterfactual assumptions.

## Tests without model weights

```sh
node --test experiments/agentic-waterfall/control/control.test.mjs
python -B experiments/agentic-waterfall/control/test_score.py
```
