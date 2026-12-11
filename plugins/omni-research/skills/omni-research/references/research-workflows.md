# Review, parallel search, and evidence reuse

Run the following commands with `node <script>`, using the bundle script referenced from the skill. Ordinary searches and continuations still use `start`, `record`, and `finish`.

## Review a saved investigation

1. Run `review-plan update <research.json> [since] [through]` or `review-plan audit <research.json> [since] [through]`. Use ISO dates. Update covers publications after `since` through `through`, inclusive at the end. The default baseline uses the saved review's end date or the latest recorded research date. Supply an explicit date if the user specified a historical cutoff.
2. Write the emitted plan to JSON, adapt its lead wording to the question, preserve its `review` settings, and pass the original file to `start <plan.json> <new-checkpoint-dir> <research.json>`. Consult both the previous findings and the web. For Audit, investigate missing perspectives, origin and independence, and counterevidence. For Update, search for new items and also revisit the important citations, including unchanged pages.
3. For a page revision, reuse the existing source ID and record comparable excerpts using a stable section locator. A dated archive can supply a missing baseline excerpt. Record the archive under its own source ID, set `captured_on` on its observation in addition to `observed_on`, and add an `archives` relationship pointing to the original source. A changed excerpt supports a change between observations. A matching excerpt supports equality of the inspected passage. For a new item, record its publication date separately from the access date. Relate contradictions, refinements, and independently corroborated findings to earlier `F` IDs in the round.
4. Add any relevant `evidence` to the finish draft, and run `review-preview <checkpoint-dir> <draft.json>`. Use the returned changes, affected findings, and unresolved coverage in the localized summary before calling `finish`. The update preserves the original bundle and writes `review.json` alongside the new report.

`review.json` reports sources published within the period, older newly found sources, and records with ambiguous or outside-window dates. For revisited sources it distinguishes changed, matching, and incomparable excerpts. It lists evidence-linked claim changes, source relationships, search-route outcomes, and gaps before and after. Audit includes known underlying origins and source IDs whose origins could not be verified. Use those records to interpret the strength of the evidence.

## Record evidence and relationships

An optional finish-draft `evidence` object takes observations and source relationships. A locator should identify a stable section, table cell, paragraph, or other reproducible anchor. Quote the exact text inspected. A source relationship is an edge from the record inspected in this run to a known target record. Use `cites`, `reprints`, `revises`, or `archives` when the record supports the stated relation. Claim-to-claim relations are recorded in the round's findings.

```json
{
  "evidence": {
    "observations": [
      {"source_id":"S1","locator":"Effective date","quote":"Effective May 1.","observed_on":"2026-02-10"}
    ],
    "source_relations": [
      {"from_source_id":"S2","to_source_id":"S1","relation":"cites","locator":"Implementation schedule","quote":"See the official schedule."}
    ]
  }
}
```

The script validates source and finding IDs. Evaluate the excerpt's meaning and actual provenance using the inspected records. Use `origin_url` on verified claims of common or independent origin. Keep an archive capture date, the original source publication date, and today's access date separate.

## Search two independent branches

Run `batch <checkpoint-dir>` after assigning meaningful dimensions in the plan. When the result contains two slots, each slot gives the round number, lead, and reserved query budget. Submit their independent queries in a grouped search call if supported by the host. Attribute each query and result to its own branch. Reconcile source IDs, repeated queries, and finding IDs in slot order and call `record-batch <checkpoint-dir> <rounds.json>` with the array of two ordinary round drafts. One invalid draft leaves both slots uncommitted; fix the drafts and retry. If the batch is empty or the work needs to be sequential, call `record` for the normal next lead.

## Use alternate source routes

- Use `discover crossref <bibliographic query>` for candidate papers or `discover crossref <DOI>` for referenced DOIs in the record. Open the original text or a legitimate accessible copy before using it as evidence. [Crossref REST API](https://www.crossref.org/documentation/retrieve-metadata/rest-api/)
- Use `discover wayback <public URL> [YYYY-MM-DD]` to find the nearest archive capture. Check the actual capture date and compare it to the investigation period. Open the snapshot to inspect its content. [Internet Archive Availability API](https://archive.org/help/wayback_api.php)
- If a provider is unavailable or empty, try the source owner's archive, publisher catalog, web search, citations, or prior tagged versions. A connector result is a lead for inspection. The built-in web search remains available.

List each provider query in the round's `queries` using a route prefix when needed to distinguish distinct searches. Use optional `route_attempts` to record results and access problems, for example `[{"route":"crossref","target":"adoption schedule","status":"unavailable"}]`. Routes are `web`, `publisher`, `citation`, `crossref`, or `wayback`. Status is `found`, `no_results`, `unavailable`, or `blocked`.

## Reuse and export investigations

Run `lookup <research-root-or-file> <query>` to find matching findings with their cited sources. To reuse selected findings in a new investigation, add `"reuse": [{"path":"./adoption/research.json","finding_ids":["F1"]}]` to the new plan. Paths are relative to the plan file. Supply a question, scope, and at least one lead. The script imports selected findings, deduplicates source URLs, maps their IDs, and records provenance. It also brings over timeline and conflicts when every cited source was selected. Review older evidence for relevance and recency.

Run `export <research-root-or-file> <new-output-dir>` to produce `knowledge-graph.json` and JSONL for investigations, sources, claims, events, relationships, and observations. Source nodes use canonical URLs, findings preserve citations and origin records, and relationships point to stable graph IDs. Unreadable bundles are reported in `skipped`.

## Run a monitored update

Create a local watch configuration with a saved baseline, an output folder dedicated to the watch, and an interval in days. Optionally set `since` for the initial date and use the usual `budget` or `limits` fields. Paths are relative to the watch file.

```json
{
  "baseline": "./baseline/research.json",
  "output_root": "./weekly-updates",
  "interval_days": 7,
  "budget": "quick"
}
```

Call `monitor-plan <watch.json> [YYYY-MM-DD]` from the watch's scheduled Codex task or on demand. If due, use its baseline, checkpoint, output path, and Update plan. Resume a checkpoint at the supplied path if it already exists. A later invocation can recover a pending checkpoint bound to the current baseline. Completed updates become the baseline through their recorded parent bundle identity. The date argument can be set from the scheduler's timezone. The host scheduler triggers each run.

Use `review.json` to surface evidenced changes, an incomplete investigation, or a blocked source route that needs attention. If the update completed and found neither material evidence changes nor actionable gaps, keep the report on disk and return a quiet completion status.
