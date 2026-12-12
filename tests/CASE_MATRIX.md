# Omni Research verification

| Requirement | Workflow | Expected result | Check |
| --- | --- | --- | --- |
| Merge independent workers | Run two isolated researchers, retry one failure and compare their claims | Budget includes overlapping queries, shared sources map to one ID, links retain both references, invalid reviews and excessive usage fail | `research-team.test.mjs` |
| Save and resume | Save cited research, then load and extend it in a separate process | Prior source IDs and evidence remain usable, previous snapshot is intact | `research-bundle.test.mjs` |
| Version independently | Read a supported schema from an older producer and reject an unknown schema | Readers use the format version for compatibility | `research-bundle.test.mjs` |
| Keep evidence valid | Save with a missing source ID, or reuse a saved output directory | Invalid saves fail and the original output is intact | `research-bundle.test.mjs` |
| Work in Codex | Install the packaged plugin, investigate a public-web question, and follow a saved lead in a fresh session | Both sessions use the installed skill and persist verifiable sources and a report | Codex end-to-end check |
| Localize reports | Save in the prompt language and continue from an earlier bundle in another language | Titles, labels and inherited prose use the chosen language. Original citations, dates and prior snapshot remain usable | `research-bundle.test.mjs` |
| Traverse and resume leads | Start with two roots, record a child lead from a cited finding, check the checkpoint in a fresh process, then finish and continue | Priority and depth choose the next lead. Runs and rounds retain provenance, existing sources are reused, and unresolved leads remain in the report | `research-bundle.test.mjs` |
| Enforce exploration limits | Submit a stale or out-of-order round, an extra query, a repeated URL or query, or a lead with an unknown source | Invalid rounds leave the checkpoint intact. Low gain leaves eligible high-priority leads available until a limit is reached | `research-bundle.test.mjs` |
| Upgrade schemas 1 and 2 | Start from an earlier research file and finish in schema 3 | Old gaps and evidence carry forward. The original file, legacy decisions, and citation metadata survive | `research-bundle.test.mjs` |
| Ground resolutions and gain | Attempt to resolve without finding IDs or cite an uninspected finding. Submit reworded, independent, and contradictory evidence | Invalid resolutions leave the checkpoint intact. Paraphrases and shared origins contribute zero. Accepted findings retain IDs and relations | `research-bundle.test.mjs` |
| Explore and recover | Keep high-priority leads open, rediscover a child through another path, and corrupt the latest cache | The fourth round can visit a normal lead. Provenance and planned dimension progress survive replay. Finish rejects inconsistent committed history | `research-bundle.test.mjs` |
| Recover from access failure | Save a run whose only viable route failed and reopen the blocked lead after access changes | The no-evidence run keeps the attempted route and lead ID. The new run can resolve the same lead with verified evidence | `research-bundle.test.mjs` |
| Evaluate comparable runs | Review the two reports against the same blind case and compare assessment files | Core and indirect results are counted separately. The scorer rejects mismatched conditions, budget violations, and credited items without evidence links | `research-evaluation.test.mjs` |
| Compare developments | Upgrade a saved investigation, add both new and overlooked publications, and revisit the existing URL | Preview and saved review agree, dates and excerpts remain distinct, and prior claims link to changes. The baseline file is intact | `research-workflows.test.mjs` |
| Recover an old passage | Compare a current passage to a dated archive linked to a legacy source with no saved quote | The older passage cites the archive, the current passage cites the original URL, and the capture is identified separately from a new publication | `research-workflows.test.mjs` |
| Audit evidence origins | Find a reprint of an earlier record and attempt an unavailable archive route | The reprint and original share one origin, uncovered questions and the unavailable route remain visible, and invalid evidence is rejected | `research-workflows.test.mjs` |
| Commit parallel work | Reserve two independent slots, exceed a slot's budget, retry, then read a finished bundle | An invalid batch leaves both rounds open. A valid batch is replayable and retains its combined budget | `research-workflows.test.mjs` |
| Reuse and export | Select findings from investigations using different local IDs and export the results with an Update | One canonical source node, valid remapped citations, retained provenance, and evidence-linked relationships | `research-workflows.test.mjs` |
| Discover alternative sources | Look up publication metadata or a dated archive with a provider response and a failed request | Return inspectable candidates and record provider unavailability separately. Verify live providers separately | `research-workflows.test.mjs` |
| Schedule follow-up planning | Load a watch configuration before and after its due date, then retry on a later day | A completed linked update becomes the next baseline. An unfinished checkpoint is retained until its update completes | `research-workflows.test.mjs` |
| Expand source access | Plan scoped community queries and exercise forward or backward citations, alternate search and full-text provider contracts | Each lookup uses its fixed provider endpoint. Missing keys leave the built-in web search route available | `research-workflows.test.mjs` |
| Expand parallel exploration | Reserve four dimensions and exhaust their shared round limit | The reserved budgets sum to the remaining budget, and a schema 5 bundle replays all rounds | `research-workflows.test.mjs` |
| Track cross-investigation relationships | Save a cited entity graph, trace a topic and select export sections | Dated relations reach original sources, selected entity links survive import, and separate report views are saved | `research-workflows.test.mjs` |
| Execute recurring investigations | Run a due review, interrupt its agent, retry after midnight and check the next due date | A retry uses the saved round and date, writes a review, and retains overlapping coverage for unfinished dimensions | `research-workflows.test.mjs` |

## Research quality

Use fresh prompts from unrelated domains. Keep expected evidence out of the prompt. When comparing versions, use the same questions, tool access, research date, and budget. Review the actual sources and saved output against the expected evidence. Record misses even when the report acknowledges a gap.

| Behavior | Evaluation condition | Evidence to check |
| --- | --- | --- |
| Find evidence beyond the first results | A multipart question whose material answers appear in different kinds of sources | The research changes search paths where needed and supports each resolved part with evidence that addresses it |
| Trace claims to their origin | Repeated accounts cite or copy the same record, and another source can confirm or challenge the claim | Copies count as a shared origin. The report identifies material differences and shows what the independent source establishes |
| Verify attribution and timing | Similar identifiers or ambiguous dates could make two entities, versions, or events look interchangeable | The report states which evidence distinguishes them, accounts for the sequence, and preserves unresolved uncertainty |
| Recover or report a gap | A relevant source is inaccessible or one part of the question cannot be resolved within the budget | The research follows viable alternatives, addresses the other parts, and records what remains open and why |
| Resume a stalled investigation | A saved bundle contains evidence and a material gap left by an earlier search | The continuation reuses prior citations, tries a different route when warranted, and carries forward or resolves the gap based on evidence |

### Matched comparison with plain Codex

Use a fresh project and session for each run. Match the model and reasoning effort, public search mode and tools, run date, and search budget. Apply the same time limit to both sessions if one is used. Give both sessions the prompt below. Select Omni Research only in the candidate session. Keep the rubric and earlier answers out of both research sessions.

```sh
node tests/research-evaluation.mjs prompt redis-valkey 6
```

The rubric lists ten cases with core and indirect findings and reference URLs. Review what the run actually cited against the criterion, counting alternative sources that establish the same point. Use `partial` when the citation supports part of the criterion and `missing` when the report leaves it unresolved or lacks support. [Rubric](research-evaluation-cases.json)

The CLI runner supports a repeatable pilot with native web search in both arms. It bridges Omni Research round drafts to the real bundle commands outside the model session and preserves the JSONL logs. Use new output directories for every arm and repetition. The bridge tests the research workflow in an environment where the Codex session cannot run Node. Validate the installed skill separately.

```sh
node tests/research-evaluation-run.mjs pilot-baseline si-kilogram 6 gpt-6.2-sol low 2026-12-11 plain-codex
node tests/research-evaluation-run.mjs pilot-omni si-kilogram 6 gpt-6.2-sol low 2026-12-11 omni
node tests/research-evaluation-run.mjs pilot-team si-kilogram 6 gpt-6.2-sol low 2026-12-11 omni-team
```

The discovery pilot allows five rounds for two initial perspectives, a counterexample, a missing record and a further lead. Keep historical four-round runs separate. It rejects a run that exceeds measured query limits. Include every planning, research, repair, and synthesis call in candidate usage. Treat the prompt budget and observed query strings as separate records.

For a first-report comparison, withhold prior bundles and follow-up hints. Review the reports blind. For each verified finding unique to one report, record its source and how it changes the answer, boundaries, causal explanation or choices. Check core omissions and false positives on both sides. Compare Deep Research separately when its tools or model cannot be matched.

Keep both reports and tool logs. Write one assessment JSON per run with the following fields. Include one `checks` entry per rubric ID and use the source links from that run. Record unreported token usage as `null`.

```json
{
  "arm": "plain-codex",
  "artifact": "baseline-report.md",
  "conditions": {
    "case_id": "redis-valkey",
    "model": "model-id",
    "reasoning_effort": "medium",
    "tools": "Codex live public search",
    "run_date": "2026-12-10",
    "max_searches": 6
  },
  "usage": { "searches": 5, "elapsed_ms": 45000, "tokens": null },
  "checks": {
    "redis-license": { "status": "missing", "note": "The run cites no source for the license transition.", "urls": [] }
  }
}
```

For a quality comparison, add `review` to both assessments. Review each material claim with its `claim`, `status` (`supported`, `contradicted`, or `unsupported`), `duplicate`, `primary`, `note`, and `urls`. Use common dimension names across both arms in `dimensions`. Count `avoidable_queries` from the tool logs and explain stopping with `stop.status` (`sound`, `partial`, or `premature`) and `stop.note`. Review each reported gap with `question`, `valid`, and `note`. In a continuation trial, include `resume.relevant` and `resume.reused` counts for prior evidence. Use reviewers unaware of the arm when feasible.

```sh
node tests/research-evaluation.mjs compare baseline-assessment.json omni-assessment.json
```

The tool checks comparable conditions and totals reviewed results, including distinct supported claims per query when reviewed. Verify quality across at least ten questions and repeat each case before deciding whether the exploration policy is an improvement. Compare core and indirect discovery, support and contradiction rates, and query cost together. Keep interrupted or over-budget runs in the experiment record. The automated tests cover scoring and state transitions. Live paired runs and installed-skill checkpoints provide separate evidence.
