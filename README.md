# 🌊 Agentic Waterfall

Tell the feed, "I already bought the camera. Show me how to film from the sidelines." Waterfall uses the request, recent browsing, and what it knows about you to decide what to search for, what to move up in the feed, and what to remember.

[📄 Paper (arXiv)](https://arxiv.org/abs/2611.34407) · [📦 Waterfall Dataset](https://github.com/XiaoLuoLYG/agentic-waterfall-dataset) · [🤗 Hugging Face](https://huggingface.co/datasets/XiaoLuoLYG/agentic-waterfall-dataset) · [👾 ModelScope](https://modelscope.cn/datasets/XiaoLuoLYG/agentic-waterfall-dataset) · [🏆 Leaderboard](https://xiaoluolyg.github.io/agentic-waterfall-dataset/) · [🔁 Reproduce results](docs/reproduce.md) · [📚 Citation](#citation)

![The Waterfall agent looks up filming tips, updates the feed, and keeps the user's camera in mind.](docs/assets/waterfall-method.png)

## 🖥️ Try the demo

[Open the live demo](https://agentic-waterfall-research.scofieldlyg.chatgpt.site).

To run locally, use Node.js 22.13 or newer.

```sh
git clone https://github.com/XiaoLuoLYG/Agentic-Waterfall.git
cd Agentic-Waterfall
node demos/agentic-feed-site/scripts/local-demo.mjs
```

Open `http://127.0.0.1:4196`. Make a local account, choose an interest, and browse the feed. Give the feed a new instruction and open the trace to see the next decision. The sample catalog runs without API keys. It uses scripted decisions so you can try the feed and the same action runtime locally.

To use your own model and content providers, see the [demo setup](demos/agentic-feed-site/README.md).

### Try a change of direction

With the local demo running, open [the interactive project page](http://127.0.0.1:4196/project.html) without an account. Pick a topic, change the starting preference and compare the same cards under three rules. Try asking a fixed mixture to focus. The cards stay diverse even though the instruction has no effect. The examples are fictional and independent of your account.

In the regular demo, **Focus**, **Broaden** and **Restore** fill in a draft. Edit or undo the draft before sending it. Restore reuses an earlier request when available. It cannot rewind the account, viewing history or model state.

For a separate research probe with annotated arguments, see [direction and recovery](experiments/agentic-waterfall/control/README.md).

## Run the core

```sh
node examples/run-core.mjs
```

The example searches two sample cards and recommends the one about filming. It prints the IDs and action receipts so you can see what the runtime did. The browser demo and benchmark runners load the same [Waterfall core](demos/agentic-feed-site/lib/waterfall/waterfall-core.mjs).

## 📊 Reproduce the paper results

Score replay recalculates the published scores from saved rankings and judgments, without calling a model. The [reproduction guide](docs/reproduce.md) has the downloads and commands, plus instructions for running the benchmark adapters on new predictions.

![The replay protocol freezes a browsing history and asks each system for a ranking at the same checkpoint.](docs/assets/waterfall-dataset.png)

## Repository layout

```text
examples/run-core.mjs          Small runnable core example
demos/agentic-feed-site/
  lib/waterfall/               Shared core, model and data adapters
  public/                     Browser interface
  scripts/                    Local demo and research service
  drizzle/, db/               Hosted database schema and migrations
demos/agentic-feed/            Compatibility imports used by research
experiments/agentic-waterfall/ Input preparation, runners, scorers
methods/agentic-waterfall/     Baseline methods and their adapters
output/agentic-waterfall/      Frozen source dependencies for paper runs
docs/                         Setup, results, figures, and research notes
```

The active core is `demos/agentic-feed-site/lib/waterfall/waterfall-core.mjs`. The demo and current research adapters import it. The source files under `output/` preserve the adapters used by the archived experiments; those files are needed to reproduce the recorded runs. Data downloads and the leaderboard live in the [dataset repository](https://github.com/XiaoLuoLYG/agentic-waterfall-dataset).

The original Agentic Waterfall code is available under the [MIT License](LICENSE). Third-party software retains its own licenses.

## Citation

```bibtex
@misc{luo2026agenticwaterfallintentdriveninformation,
  title={Agentic Waterfall: An Intent-Driven Information Discovery Framework
         for Reclaiming User Control in the Attention Economy},
  author={Yige Luo and Shining Zhang and Jikun Liu and Hongjiao Qiang and Ran Guan},
  year={2026},
  eprint={2611.34407},
  archivePrefix={arXiv},
  primaryClass={cs.AI},
  url={https://arxiv.org/abs/2611.34407},
}
```
