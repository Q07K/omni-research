# Exploration and checkpoints

Use the same checkpoint directory throughout a run. `start` selects the first lead, `record` saves one round and selects the next, and `frontier` restores the latest recorded state in a fresh session. Its output includes prior searches and paths recorded in the current run. An interrupted round can be retried with the same `next_round`. Keep drafts outside the checkpoint directory.

## Start a run

```sh
node research-bundle.mjs start plan.json research/standard-checkpoint
node research-bundle.mjs start follow-up.json research/next-checkpoint research/standard/research.json
```

```json
{
  "question": "How did the standard change?",
  "scope": "Public records through 2026-12-10",
  "leads": [
    { "question": "What did the final vote establish?", "priority": "high", "reason": "The vote could date the standard's adoption." }
  ],
  "limits": { "max_rounds": 8, "max_searches": 16, "max_depth": 3, "low_gain_rounds": 3 }
}
```

Use `high` for questions that could establish, overturn, or materially qualify the answer. Use `normal` for relevant supporting questions. The example values for `limits` are the defaults. Roots have depth `0`. Use fewer rounds or searches when the user's budget is smaller. Live search runs in Codex. The script budgets recorded queries and rounds, including each query string in a batched call.

On continuation, omit the original `question`. An omitted `scope` inherits the previous scope. Use `leads` for new questions and `reopen_lead_ids` for blocked leads with a plausible new search path. Pending leads and known source IDs carry forward automatically. A saved schema 1 bundle's string gaps become root leads whose earlier discovery paths are unknown.

## Record a round

```sh
node research-bundle.mjs frontier research/standard-checkpoint
node research-bundle.mjs record research/standard-checkpoint round.json
```

```json
{
  "number": 1,
  "lead_id": "L1",
  "queries": ["committee standard adoption vote minutes"],
  "visited_source_ids": ["S1"],
  "attempted_urls": [],
  "sources": [{ "id": "S1", "url": "https://example.org/vote", "title": "Vote minutes", "kind": "primary", "accessed_on": "2026-12-10" }],
  "findings": [{ "text": "The committee adopted the standard by vote.", "source_ids": ["S1"] }],
  "outcome": "resolved",
  "reason": "The minutes record the decision and cite an earlier proposal.",
  "leads": [{ "question": "What alternatives did the proposal consider?", "priority": "normal", "reason": "The minutes mention an alternative timetable.", "discovered_from": ["S1"] }]
}
```

- Copy `next_round` to `number` and `decision.next_lead_id` to `lead_id`. The script gives priority to `high` leads, then selects the least-attempted lead in discovery order. The same lead question can be promoted when new evidence makes it material.
- List newly inspected documents in `sources` using the [source format](research-format.md). List all inspected evidence for this round, including reused IDs, in `visited_source_ids`. List attempted but inaccessible pages in `attempted_urls`. Reuse the existing ID if the script detects the same source URL. URL comparison removes common tracking parameters and document fragments while preserving content-bearing query parameters and hash routes.
- List actual query strings and use `[]` for rounds that follow a citation or inspect an existing source. To repeat a previously stalled inquiry within the same run, change the query or follow a source link.
- Cite visited sources in each new `finding` and child lead. The script assigns IDs and depths to children. Use `[]` when there are no new sources, findings, or leads. Record `elapsed_ms` or `tokens` only if the host exposes measurements for this round.
- Mark the lead `pending` if there is a remaining route, `resolved` when an existing or new finding backed by a source visited in this round answers it, `blocked` if access prevents progress, or `excluded` with a reason tied to the scope.

## Finish a run

```sh
node research-bundle.mjs finish research/standard-checkpoint synthesis.json research/standard
```

The draft contains `summary`, optional `timeline` and `conflicts` additions, and a localized `stop_reason` describing what the recorded decision means for this investigation. Supply `report.labels` from the [report format](research-format.md). Use `report.previous` to translate previously saved evidence for the report and `report.gaps` to translate the derived gap list in lead order. Translations in `report` affect only the rendered Markdown. On a cross-language continuation, use `report.question` for the translated original question and supply the localized scope in the plan.

`finish` uses the recorded sources and findings and derives the gaps from pending and blocked leads. When access or budget prevented you from confirming anything, summarize the limitation and save the result so another run can try those leads again. Finishing requires one of these stopping conditions.

| Decision | Condition |
| --- | --- |
| `frontier_exhausted` | All recorded leads are resolved or excluded |
| `blocked` | No pending leads and at least one blocked lead |
| `round_budget` | The run consumed its allotted rounds |
| `depth_limit` | The remaining pending leads exceed the depth limit |
| `low_gain` | The configured number of consecutive rounds added no new finding text and no eligible high-priority lead remains |
| `search_budget` | The query budget is exhausted and the synthesis supplies a `search_limit` explanation for why the next lead requires a search |
| `user_limit` | The synthesis supplies a `user_limit` explanation for an external time, source, or cost limit |

Coverage counts describe the leads recorded in the investigation. New findings are counted by normalized wording, so assess substantive novelty and independence against the sources. The output `research.json` uses schema 2 and contains `exploration.leads` and `exploration.runs` with run genealogy, rounds, source and query history, usage, coverage, and stop decisions. The previous snapshot and the checkpoint directory remain available. The script reads schema 1 through `read` and `start`, in addition to supporting the original `save` and `continue` commands for schema 1 integrations.
