# Omni Research report fields and legacy drafts

Pass UTF-8 JSON to the bundle script. Use the [exploration workflow](research-frontier.md) for a new or continued investigation. The source, citation, timeline, and report language fields below also apply to that workflow. The `save` and `continue` draft shapes are provided for integrations using schema 1. The script writes `report.md` and `research.json` to a fresh directory and prints their paths.

## Initial draft

| Field | Value |
| --- | --- |
| `question` | Original research question |
| `scope` | Time period, focus, and scope of the evidence |
| `summary` | Synthesis based on the cited findings |
| `sources` | Array of source objects |
| `findings` | Array of evidence objects with `text` and `source_ids` |
| `timeline` | Array of evidence objects with `text`, `source_ids`, and event `date` |
| `conflicts` | Array of evidence objects with `text` and `source_ids` |
| `gaps` | Array of material questions that remain open, missing evidence, or access limits written as strings |
| `stop_reason` | Important search routes checked and why this pass ended |
| `report` | Localized report labels and, on continuation, translations of inherited text. See below. |

Each source has a unique `id` (`S1`, `S2`, etc.), public HTTP(S) `url`, `title`, `kind` (`primary`, `independent`, or `other`), and `accessed_on` (`YYYY-MM-DD`). `published_on` is optional. Dates in `timeline` or `published_on` can use only the known precision (`YYYY`, `YYYY-MM`, or `YYYY-MM-DD`). A source repeated elsewhere is independent corroboration only if it supplies independent evidence.

Every evidence object cites one or more source IDs. Include at least one source and finding in a legacy draft. Use `[]` for `timeline`, `conflicts`, or `gaps` if there are no entries. Write all reader-facing prose and source descriptions in the chosen output language.

## Report language

Supply `report.labels` on each save and continuation. Its required keys are `title`, `question`, `scope`, `summary`, `findings`, `timeline`, `conflicts`, `gaps`, `stop_reason`, `sources`, `empty`, `primary`, `independent`, `other`, `published`, and `accessed`. Each value is a nonempty, single-line label in the chosen output language. `empty` is the sentence used where a list has no entries. Localize the display labels only. JSON keys, source types, dates, IDs, and URLs keep their defined format. Existing drafts without `report` still render with the original English labels.

## Continuation draft

Read the saved bundle first. The script keeps the original question and scope, unless the draft supplies an updated `scope`. Give `sources`, `findings`, `timeline`, and `conflicts` only as additions, with `[]` when there is nothing to add. Reuse existing IDs when citing past sources and give each newly inspected source a fresh ID. Explain a corrected finding with new evidence and clarify the current interpretation in the synthesis.

If the output language differs from the saved text, supply the translated original question as `report.question` and a translated `scope` in the draft. For other inherited prose, use `report.previous` with `source_titles`, `findings`, `timeline`, and `conflicts` as needed. Each supplied array contains one translated string per corresponding entry returned by `read`, in the same order. Translate the title or text only and preserve its meaning. The new snapshot retains the same source IDs, URLs, dates, and citations. The original snapshot and the original question in the data remain available unchanged.

Supply the current `summary`, complete remaining `gaps`, and this pass's `stop_reason`. Use the saved outcome from the new directory for the next continuation. The script leaves the prior result intact.

## Saved versions

The script adds `schema_version` for data compatibility and records `plugin_version` from the installed manifest. `read` and `start` accept schemas 1–6. Use `continue` for schema 1 integrations. Schema 4 preserves the original paired batches, source routes, evidence and review metadata. Schema 5 adds variable parallelism, additional providers, entities and dated relationships. Schema 6 retains first-pass discovery questions, probe results and newly identified dimensions through later runs. Drafts omit both version fields. See the [workflow reference](research-workflows.md) for report templates and view files.
