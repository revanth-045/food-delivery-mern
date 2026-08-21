"""
Faithfulness and answer-relevancy over the traces written by runEval.js.

    python3 -m venv .venv && ./.venv/bin/pip install -r evals/requirements.txt
    ./.venv/bin/python evals/ragas_eval.py evals/results/routed.jsonl

Deliberately a separate process: the Node side stays dependency-free, and the
JSONL file is the seam between them. Out-of-scope rows are skipped - a correct
refusal has no retrieved context, so faithfulness is undefined for it rather
than zero.
"""
import json
import sys
from pathlib import Path

from datasets import Dataset
from ragas import evaluate
from ragas.metrics import answer_relevancy, faithfulness


def load(path: Path) -> Dataset:
    rows = []
    for line in path.read_text().splitlines():
        if not line.strip():
            continue
        r = json.loads(line)
        if r.get("error") or r["bucket"] == "out-of-scope":
            continue
        if not r.get("contexts"):
            continue
        rows.append({
            "question": r["question"],
            "answer": r["answer"],
            "contexts": [str(c) for c in r["contexts"]],
            "ground_truth": r.get("ground_truth", ""),
        })
    if not rows:
        sys.exit("no scoreable rows - run `npm run eval` first")
    return Dataset.from_list(rows)


def main() -> None:
    path = Path(sys.argv[1] if len(sys.argv) > 1 else "evals/results/routed.jsonl")
    if not path.exists():
        sys.exit(f"{path} not found - run `npm run eval` first")

    dataset = load(path)
    print(f"scoring {len(dataset)} rows from {path.name}\n")

    result = evaluate(dataset, metrics=[faithfulness, answer_relevancy])
    print(result)

    out = path.with_suffix(".ragas.json")
    out.write_text(json.dumps(result.to_pandas().to_dict(orient="records"), indent=2))
    print(f"\nper-row scores written to {out}")


if __name__ == "__main__":
    main()
