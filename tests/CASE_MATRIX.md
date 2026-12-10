# Omni Research verification

| Requirement | Workflow | Expected result | Check |
| --- | --- | --- | --- |
| Save and resume | Save cited research, then load and extend it in a separate process | Prior source IDs and evidence remain usable, previous snapshot is intact | `research-bundle.test.mjs` |
| Version independently | Read a supported schema from an older producer and reject an unknown schema | Readers use the format version for compatibility | `research-bundle.test.mjs` |
| Keep evidence valid | Save with a missing source ID, or reuse a saved output directory | Invalid saves fail and the original output is intact | `research-bundle.test.mjs` |
| Work in Codex | Install the packaged plugin, investigate a public-web question, and follow a saved lead in a fresh session | Both sessions use the installed skill and persist verifiable sources and a report | Codex end-to-end check |
| Localize reports | Save in the prompt language and continue from an earlier bundle in another language | Titles, labels and inherited prose use the chosen language. Original citations, dates and prior snapshot remain usable | `research-bundle.test.mjs` |
| Traverse and resume leads | Start with two roots, record a child lead from a cited finding, check the checkpoint in a fresh process, then finish and continue | Priority and depth choose the next lead. Runs and rounds retain provenance, existing sources are reused, and unresolved leads remain in the report | `research-bundle.test.mjs` |
| Enforce exploration limits | Submit a stale or out-of-order round, an extra query, a repeated URL or query, or a lead with an unknown source | Invalid rounds leave the checkpoint intact. Low gain leaves eligible high-priority leads available until a limit is reached | `research-bundle.test.mjs` |
| Upgrade schema 1 | Start from an earlier research file and finish in a different report language | Old gaps carry into schema 2 as leads, original evidence and file contents survive, and the rendered text uses the supplied translations | `research-bundle.test.mjs` |
| Recover from access failure | Save a run whose only viable route failed and reopen the blocked lead after access changes | The no-evidence run keeps the attempted route and lead ID. The new run can resolve the same lead with verified evidence | `research-bundle.test.mjs` |
| Evaluate comparable runs | Review the two reports against the same blind case and compare assessment files | Core and indirect results are counted separately. The scorer rejects mismatched conditions, budget violations, and credited items without evidence links | `research-evaluation.test.mjs` |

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

The case IDs are `redis-valkey`, `attention-alternatives`, and `mcp-a2a`. The rubric gives core and indirect findings and reference URLs for each case. Review what the run actually cited against the criterion, counting alternative sources that establish the same point. Use `partial` when the citation supports part of the criterion and `missing` when the report leaves it unresolved or lacks support. [Rubric](research-evaluation-cases.json)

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

```sh
node tests/research-evaluation.mjs compare baseline-assessment.json omni-assessment.json
```

The tool checks comparable conditions and totals reviewed results. Verify claims against the cited documents during review, and retain the logs when assessing repeated queries, timing, and resume behavior. The automated tests exercise the scorer and the CLI state transitions. Live paired runs and the installed-skill checkpoint workflow are separate verification steps.
