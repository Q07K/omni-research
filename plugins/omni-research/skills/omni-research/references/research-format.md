# Omni Research draft format

Pass UTF-8 JSON to the bundle script. Use a fresh output directory. The script writes `report.md` and `research.json`, and prints the resulting paths.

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
| `gaps` | Array of open leads or coverage limitations written as strings |
| `stop_reason` | Why this research pass ended |

Each source has a unique `id` (`S1`, `S2`, etc.), public HTTP(S) `url`, `title`, `kind` (`primary`, `independent`, or `other`), and `accessed_on` (`YYYY-MM-DD`). `published_on` is optional. Dates in `timeline` or `published_on` can use only the known precision (`YYYY`, `YYYY-MM`, or `YYYY-MM-DD`). A source repeated elsewhere is independent corroboration only if it supplies independent evidence.

Every evidence object cites one or more source IDs. Include at least one source and finding. Use `[]` for `timeline`, `conflicts`, or `gaps` if there are no entries. Write summary and evidence text in the user's language.

## Continuation draft

Read the saved bundle first. The script keeps the original question and scope, unless the draft supplies an updated `scope`. Give `sources`, `findings`, `timeline`, and `conflicts` only as additions, with `[]` when there is nothing to add. Reuse existing IDs when citing past sources and give each newly inspected source a fresh ID. Explain a corrected finding with new evidence and clarify the current interpretation in the synthesis.

Supply the current `summary`, complete remaining `gaps`, and this pass's `stop_reason`. Use the saved outcome from the new directory for the next continuation. The script leaves the prior result intact.

## Saved versions

The script adds the integer `schema_version` for data format compatibility and records `plugin_version` from the installed manifest. `read` and `continue` validate the format version irrespective of which version of the plugin produced a bundle. Drafts omit both fields.
