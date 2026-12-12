# Exploration and checkpoints

Use the same checkpoint directory throughout a run. `start` selects the first lead, `record` commits a round, and `frontier` restores the next decision in a fresh session. The default output includes the current lead, its last attempt, related evidence, and the latest changes. Use `frontier <checkpoint-dir> --full` to replay the committed history and look up other findings, source IDs, queries, or gaps. An uncommitted round can be retried with the same `next_round`.

## Start a run

```sh
node research-bundle.mjs start plan.json research/standard-checkpoint
node research-bundle.mjs start follow-up.json research/next-checkpoint research/standard/research.json
```

```json
{
  "question": "How did the standard change?",
  "scope": "Public records through 2026-12-10",
  "budget": "standard",
  "discovery": true,
  "probes": {
    "counterevidence": "Which later ruling could have limited the vote's effect?",
    "missing_record": "What implementation records would the affected organizations have kept?"
  },
  "dimensions": ["Adoption", "Alternatives"],
  "leads": [
    { "question": "What did the final vote establish?", "priority": "high", "reason": "The vote could date the standard's adoption.", "dimension": "Adoption" }
  ],
  "limits": { "max_rounds": 8, "max_searches": 16, "max_depth": 3, "low_gain_rounds": 3 }
}
```

Use `high` for questions that could establish, overturn, or materially qualify the answer. Use `normal` for relevant supporting questions. Pick planned dimensions that fit the question, and use them to mark leads. A child inherits its parent's planned dimension unless it names another. Roots have depth `0`.

| Budget | Rounds | Recorded search queries | Depth |
| --- | ---: | ---: | ---: |
| `quick` | 4 | 8 | 2 |
| `standard` | 8 | 16 | 3 |
| `deep` | 20 | 50 | 5 |
| `omni` | 50 | 150 | 8 |

Omit `budget` for Standard. Each supplied `limits` field overrides its preset. The search budget governs recorded query strings, including individual strings in a batch. Codex is responsible for keeping actual calls within that budget.

### First-pass discovery

Fresh plans with dimensions or probes enable discovery by default. Specify `discovery: true` for a fresh plan with only leads. Existing checkpoints, continuations, reviews and undimensioned legacy plans retain their previous policy. `discovery: false` selects the earlier behavior. The script fills dimensions without a root and adds two separate checks. Supply distinct, localized questions in `probes`. Defaults are Korean for Hangul questions and English otherwise.

Investigate one lead per planned dimension before retrying paths. For a sequential round, `decision.max_searches` reserves one query for each remaining first attempt that fits in the round budget, when possible. Fall back to `decision.remaining_searches` if absent. For parallel work obey the budgets from `batch`. The two checks run sequentially so each sees the latest evidence. Unfinished checks remain gaps when limits intervene.

When `discovery` appears in the status, use its candidate claims, declared origin counts, recent queries and hosts to choose a different route. Candidate order is a heuristic. Select the most consequential claim even if it requires `frontier --full`. Include this additional field in the ordinary round draft:

```json
{
  "probe": {
    "question": "Did the appeals board suspend the April deadline for small providers?",
    "finding_ids": ["F1"],
    "expected_record": "Appeals board decisions issued after the vote",
    "impact": "The ruling narrowed the deadline to large providers."
  }
}
```

Use a new, specific question and prior finding IDs (empty only if none exist). Record a new query, new source, attempted URL or provider route. Link the result through ordinary findings and resolution IDs. Describe the uncertainty if the record was unavailable. If the check is outside scope, use `excluded` with a reason and omit `probe`. When a newly inspected source reveals a different issue, a child lead can introduce a new `dimension` in discovery runs. Check the final `round_history` for probe outcomes.

On continuation, omit the original `question` and discovery settings. An omitted `scope` inherits the previous scope. Use `leads` for new questions and `reopen_lead_ids` for blocked leads with a plausible new search path. Pending leads and known source IDs carry forward automatically. A saved schema 1 bundle's string gaps become root leads whose earlier discovery paths are unknown.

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
  "findings": [{ "text": "The committee adopted the standard by vote.", "source_ids": ["S1"], "relation": "new" }],
  "outcome": "resolved",
  "reason": "The minutes record the decision and cite an earlier proposal.",
  "resolution": { "finding_ids": ["F1"], "assessment": "answered", "reason": "The recorded decision states what the vote established." },
  "leads": [{ "question": "What alternatives did the proposal consider?", "priority": "normal", "reason": "The minutes mention an alternative timetable.", "discovered_from": ["S1"], "dimension": "Alternatives" }]
}
```

- Copy `next_round` to `number` and `decision.next_lead_id` to `lead_id`. After initial coverage and probes, the script favors high-priority leads, then the least-attempted lead in discovery order. Every fourth round under that policy reserves a slot for an eligible lead still untried in this run. Unattempted dimensions take precedence in that slot. A rediscovered question keeps its lead ID, and `discoveries` records additional parent and source paths.
- List newly inspected documents in `sources` using the [source format](research-format.md). List all inspected evidence for this round, including reused IDs, in `visited_source_ids`. List attempted but inaccessible pages in `attempted_urls`. Reuse the existing ID if the script detects the same source URL. URL comparison removes common tracking parameters and document fragments while preserving content-bearing query parameters and hash routes.
- List actual query strings and use `[]` for rounds that follow a citation or inspect an existing source. To repeat a previously stalled inquiry within the same run, change the query or follow a source link.
- Cite visited sources in each new `finding` and child lead. The script assigns IDs and depths to children. Use `[]` when there are no new sources, findings, or leads. Record `elapsed_ms` or `tokens` only if the host exposes measurements for this round.
- Mark the lead `pending` if there is a remaining route, `resolved` when evidence answers its question, `blocked` if access prevents progress, or `excluded` with a reason tied to the scope. For `resolved`, give `resolution.finding_ids`, `assessment: "answered"`, and a reason connecting the findings to the lead. Each finding must cite at least one source inspected this round. The researcher judges whether those sources answer the question.

### Classify each finding

Use the known finding IDs and compare the meaning, scope, and evidence before choosing a relation. Accepted findings receive sequential IDs beginning at `next_finding_id`. A later entry in the same round can refer to an earlier accepted entry. A corroboration names one supported finding. When evidence refines or contradicts several findings, include each relevant ID.

| Relation | When to use it | Gain |
| --- | --- | --- |
| `new` | A materially new fact or claim | Claim novelty |
| `duplicate` | The same claim and evidence, including a paraphrase | None |
| `corroborates` | An existing claim with a newly verified independent basis | Evidence gain |
| `contradicts` | Evidence that challenges a prior finding | Contradiction gain |
| `relates` | A supported connection between at least two distinct findings | Relationship gain |
| `refines` | Evidence that narrows an existing uncertainty or qualifies a finding | Uncertainty reduction |

Give `corroborates` sources an `origin_url` that identifies their verified evidentiary basis. Use the same origin for copies, derivative accounts, or another rendering of one record. The script credits a corroboration only when its recorded origin has not already supported that claim. A duplicate or uncredited corroboration remains in the round history and consumes no finding ID. Add short verbatim `excerpts` when useful using `source_id`, `locator`, and `quote`. A resolved high-priority lead also counts toward lead resolution.

## Finish a run

The report shows each resolved probe's concrete question and impact below the summary, with citations from its resolution findings. Write these in the report language and avoid duplicating the text in the summary. Unresolved probes stay in the gap list.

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
| `low_gain` | The configured number of consecutive rounds recorded no gain across the six metrics and no eligible high-priority or untried lead remains |
| `search_budget` | The query budget is exhausted and the synthesis supplies a `search_limit` explanation for why the next lead requires a search |
| `user_limit` | The synthesis supplies a `user_limit` explanation for an external time, source, or cost limit |

Lead status counts describe recorded leads. Dimension progress reports whether each dimension recorded a search or source attempt. `finish` replays committed rounds and writes the complete exploration history. The [workflow reference](research-workflows.md) covers parallelism, provider attempts and review evidence in schemas 4 and 5. `read` and `start` replay old rounds under their recorded rules. The `save` and `continue` commands support schema 1 integrations.
