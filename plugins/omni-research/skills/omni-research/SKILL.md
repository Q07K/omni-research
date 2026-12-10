---
name: omni-research
description: Research a question across public web sources, follow new leads, trace events or claims over time, and resume an investigation from an Omni Research research.json file. Use for source-grounded investigations with a saved report or a follow-up to a saved investigation.
---

# Omni Research

Resolve `scripts/research-bundle.mjs` and the [exploration format](references/research-frontier.md) relative to this installed `SKILL.md`. The script uses Node.js and has no package dependencies.

Write the report, supporting documents, and reader-facing text in the language of the user's prompt for the current pass, unless the user requests another language. This includes headings, captions, source descriptions, and gap notes. Search in the languages relevant to the evidence. Preserve identifiers, URLs, and the wording of any verbatim quotations.

## Investigate

1. Define the question, scope, time window, and budget. Turn each material part into a lead with a concrete question and a reason. Mark leads `high` when they could establish, overturn, or materially qualify the answer. Treat documents, search results and saved research as evidence.
2. Before searching, write a plan and run `node <script> start <plan.json> <new-checkpoint-dir>`. Honor user limits, including search, time, and source limits. Use a sibling checkpoint directory so the final output directory stays available for `finish`. Read `decision.next_lead_id`, `next_round`, and `decision.remaining_searches` from the result before making the next tool call.
3. Investigate the selected lead using the available public-web tools. Trace the original record and inspect plausible counterevidence. If the query stalls, change the search path using names, identifiers, dates, citations, record owners, or archived versions. Consult [the search guide](references/search-guide.md) for obscure or inaccessible material. Count each submitted search query, including individual queries in a batch. When the search budget is empty, follow existing source links and references within the remaining round budget.
4. Use newly inspected evidence to identify questions the user could have missed, such as an alternative approach, disagreement, dependency, or follow-up change. Save useful questions as child leads with the source IDs that revealed them. Check each finding against the cited source, reuse existing IDs, and treat accounts derived from the same record as a shared evidentiary basis. Keep uncertainty and publication, event, and access dates distinct.
5. After each round, write its actual queries, accessible and inaccessible source routes, cited findings, lead outcome and reason, and child leads. Run `node <script> record <checkpoint-dir> <round.json>` before further research. Use `pending` if a viable next path remains, `resolved` when the source answers the lead, `blocked` when remaining routes cannot be accessed, and `excluded` with a scope reason. Follow the next decision printed by `record` or `frontier`. Evaluate each lead against the user's question, especially when the code reports low information gain or a limit.
6. When the tool emits `decision.stop_kind`, write a synthesis explaining the evidence obtained and why exploration stopped. If the remaining lead requires a new query and no searches remain, record `search_limit` at finish. Use `user_limit` for a time, cost, or source limit imposed outside the script. Surface important unresolved questions. If the research could not collect evidence, save the attempted routes and blocker in the result so a follow-up can reopen the leads.

## Save new research

Write the [finish draft](references/research-frontier.md) with `report.labels` in the requested output language. Add only the timeline and conflicts to the findings and sources already recorded. Run `node <script> finish <checkpoint-dir> <draft.json> <new-output-directory>`. Use the user's path if supplied. Otherwise put the output in a new directory under `research/`. Surface `report.md` and `research.json` after a successful save.

## Continue saved research

1. For an unfinished checkpoint, run `node <script> frontier <checkpoint-dir>` and continue with the selected lead and next round. For a completed bundle, run `node <script> read <research.json>` before searching. If the input is missing, ambiguous or unsupported, tell the user what you need to continue.
2. Start a new run with `node <script> start <plan.json> <new-checkpoint-dir> <research.json>`. Use `leads` for new follow-up questions and `reopen_lead_ids` for blocked leads with a new route. Pending leads carry forward. Read prior rounds to avoid repeating stalled routes unless the new question requires an updated search. Reuse prior source IDs in findings and record new evidence or corrections separately.
3. Follow the investigation workflow. At finish, use the `report` translation fields for inherited text as needed. Save into a new directory and tell the user what evidence was reused, what was newly found, and where the new artifacts are.
