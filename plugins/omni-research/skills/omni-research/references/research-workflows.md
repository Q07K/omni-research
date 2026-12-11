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

## Search independent branches

Set `parallelism` from 1 to 8 and assign meaningful dimensions in the plan. Existing plans retain their default of 2. Run `batch <checkpoint-dir>` to reserve independent leads with their round numbers and query budgets. Submit their queries in a grouped call when available. Attribute the results by branch, reconcile IDs in slot order, and call `record-batch <checkpoint-dir> <rounds.json>` with one ordinary draft per reserved slot. All drafts commit together. Use `record` for sequential dependencies or an empty batch.

## Use alternate source routes

- Use `discover crossref <bibliographic query>` for candidate papers or `discover crossref <DOI>` for referenced DOIs in the record. Open the original text or a legitimate accessible copy before using it as evidence. [Crossref REST API](https://www.crossref.org/documentation/retrieve-metadata/rest-api/)
- Use `discover wayback <public URL> [YYYY-MM-DD]` to find the nearest archive capture. Check the actual capture date and compare it to the investigation period. Open the snapshot to inspect its content. [Internet Archive Availability API](https://archive.org/help/wayback_api.php)
- Use `discover openalex "<query>"` or `discover semantic-scholar "<query>"` for papers. Pass the returned `paper_id` to a citation lookup, for example `discover openalex W123 citing` or `discover openalex W123 references`. Semantic Scholar also takes a DOI with either direction. Its optional key is `SEMANTIC_SCHOLAR_API_KEY`. An optional `OPENALEX_API_KEY` raises the OpenAlex quota. [OpenAlex API](https://help.openalex.org/api/) · [Semantic Scholar API](https://api.semanticscholar.org/api-docs/)
- Use `discover exa "<query>"` or `discover tavily "<query>"` for alternate web search. Use `discover firecrawl "<public URL>"` to retrieve available Markdown. Configure `EXA_API_KEY`, `TAVILY_API_KEY`, or `FIRECRAWL_API_KEY` through the environment when using the corresponding service. [Exa API](https://exa.ai/docs/reference/search) · [Tavily API](https://docs.tavily.com/documentation/api-reference/endpoint/search) · [Firecrawl API](https://docs.firecrawl.dev/api-reference/endpoint/scrape)
- Use `channel-plan "<topic>" [channels...]` to generate scoped queries for Codex web search. Channels are `docs`, `blogs`, `github`, `x`, `reddit`, `hackernews`, `youtube`, `chinese`, and `papers`. Select relevant channels within the budget.
- If a provider is unavailable or empty, try the source owner's archive, publisher catalog, web search, citations, or prior tagged versions. A connector result is a lead for inspection. The built-in web search remains available.

List each provider query in the round's `queries` using a route prefix when needed. Use `route_attempts` to record `found`, `no_results`, `unavailable`, or `blocked` for each provider or the `web`, `publisher`, `citation`, and `community` routes.

## Reuse and export investigations

Run `lookup <research-root-or-file> <query>` to find matching findings with their cited sources. To reuse selected findings in a new investigation, add `"reuse": [{"path":"./adoption/research.json","finding_ids":["F1"]}]` to the new plan. Paths are relative to the plan file. Supply a question, scope, and at least one lead. The script imports selected findings, deduplicates source URLs, maps their IDs, and records provenance. It also brings over timeline and conflicts when every cited source was selected. Review older evidence for relevance and recency.

Use `topic <research-root-or-file> <topic>` to find the latest entry in each matching investigation history and select the relevant saved file for follow-up. Use `trace <research-root-or-file> <claim|entity|URL>` to walk the evidence and review its original links, excerpts and dates.

In finish-draft `evidence.entities`, use objects with local ID `E1`, name, kind (`person`, `organization`, `technology`, `place`, `other`), `source_ids`, and optional `finding_ids` and `canonical_url`. In `evidence.entity_relations`, supply `from_entity_id`, `to_entity_id`, relation (`belongs_to`, `developed`, `uses`, `succeeded`, `precedes`, `causal_hypothesis`, `related_to`), `source_ids`, reason, `observed_on`, and optional `effective_on`. Keep earlier and later observations when relationships change. Reuse an entity's local ID in a continuation.

Run `export <research-root-or-file> <new-output-dir> [sections]` for `knowledge-graph.json` and JSONL for investigations, sources, claims, entities, events, relationships, observations, and gaps. A comma-separated list (for example `entities,relationships`) limits which standalone JSONL files are emitted. The graph keeps stable IDs and source citations. Unreadable bundles appear in `skipped`.

Finished investigations have `timeline.md`, `contradictions.md` and `unexplored-topics.md`, with the same localized labels and citations as the main report. Select `report.template` in a draft to control emphasis. Available layouts are `standard`, `brief`, `timeline`, `evidence`, `research`, `product`, `strategy` and `newsroom`.

## Run a monitored update

Create a local watch configuration with a saved baseline, an output folder dedicated to the watch, and an interval in days. Optionally set `since` for the initial date and use the usual `budget` or `limits` fields. Paths are relative to the watch file.

```json
{
  "baseline": "./baseline/research.json",
  "output_root": "./weekly-updates",
  "interval_days": 7,
  "budget": "quick",
  "time_zone": "Asia/Seoul"
}
```

Run `monitor-run <watch.json> [YYYY-MM-DD]` from a recurring task or on demand. It checks the schedule, uses the authenticated Codex CLI for public-web research, writes the review, and adopts completed updates as the next baseline. It resumes an interrupted checkpoint on the next run. Set optional `model` and `language` for the session. Use `monitor-watch <watch.json> [poll-seconds]` on a machine that stays on to keep checking and run due updates. Stop the foreground watcher with Ctrl+C. Use `monitor-plan` to preview a due decision without starting an investigation.

Use `review.json` to surface evidenced changes, an incomplete investigation, or a blocked source route that needs attention. If the update completed and found neither material evidence changes nor actionable gaps, keep the report on disk and return a quiet completion status.
