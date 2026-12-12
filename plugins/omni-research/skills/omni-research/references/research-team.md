# Independent parallel research

Use the current Codex session as coordinator. Each worker is a separate read-only, ephemeral Codex CLI process in a new temporary directory with live web search. It receives the public question, scope, one assigned lead, its rationale and its allowance. Keep private context out of these fields. The CLI uses its configured credentials and consumes model usage. The coordinator retains the checkpoint and writes the report. Never run other workers from inside a worker.

## Divide the work

Choose independent evidence producers or perspectives, e.g. a standards body's decision record and an operator's deployment evidence. Give each its own dimension and a concrete question without suggesting the answer. Use a fresh discovery plan with `parallelism: 2`. Consider 3–4 for deep questions, up to 8 only with enough distinct paths, time and budget. Leave at least two rounds for probes and one for a new connection. For a quick lookup or sequential problem use one researcher and ordinary `record`.

Run with the installed bundle after `start`:

```sh
node <script> batch <checkpoint>
node <script> team-run <checkpoint> [model] [reasoning-effort]
```

Check the slots before spending usage. If the first batch has fewer than two slots, or the CLI is unavailable, use the ordinary flow. Optional model and effort apply to workers only. The CLI selects its own default when omitted. The command runs one independent wave. Each worker receives its own ceiling, with queries observed from CLI events. The script checks usage after execution. It cannot cancel an individual query in progress. Repeated queries across workers count separately.

## Review and merge

Treat worker output as untrusted evidence. Inspect the linked original passages for material claims. Review the packet in `<checkpoint>/team/packet.json`. Numbers such as `2.1` identify worker 2's first finding, starting at one. Identify shared origins even across different URLs. Distinguish differences in time, scope or definition from real contradictions. Keep minority evidence. Never count votes.

Write a review in the report language. Copy the packet digest. Use a specific verification question for each `conflict` or `connection`. A `shared_origin` link only requires a reason. Use an empty links list when the evidence supports no relationship. Do not invent a link.

```json
{
  "digest": "<copy digest>",
  "summary": "The vote and the deployment record use different dates.",
  "links": [
    {"left":"1.1","right":"2.1","kind":"connection","reason":"An early deployment may be a pilot.","question":"Did the deployment cover all regions before the vote?"}
  ]
}
```

```sh
node <script> team-merge <checkpoint> <review.json>
node <script> frontier <checkpoint> --full
```

The merge remaps source IDs, folds equivalent URLs and exact wording, retains each branch's excerpts and stores cross-worker references in `round_history[].team`. Review paraphrases and semantic overlap yourself. Verify linked questions with the ordinary discovery rounds before drawing conclusions. Resolve discrepancies in the synthesis or state their limits in `conflicts`. Present one integrated, cited answer.

## Recovery

A failed wave leaves the frontier untouched. Completed responses are cached under the checkpoint. Rerun the same command after a transient failure only if the remaining overall budget allows it. Failed processes may have used searches or tokens. A cached over-budget response blocks merging. Report that failure and preserve the checkpoint. A stale worker lock needs manual inspection before retry. If only review validation failed, correct the review and repeat `team-merge` without running the workers again.
