---
name: omni-research
description: Research public sources, audit missing or weak evidence, compare changes since a saved investigation, trace evidence to its origin, and reuse findings across investigations. Use for a cited report, an audit or update, or monitoring from a saved research.json.
---

# Omni Research

Resolve `scripts/research-bundle.mjs` and the [exploration format](references/research-frontier.md) relative to this installed `SKILL.md`. The script uses Node.js and has no package dependencies.

Write the report, supporting documents, and reader-facing text in the language of the user's prompt for the current pass, unless the user requests another language. This includes headings, captions, source descriptions, and gap notes. Search in the languages relevant to the evidence. Preserve identifiers, URLs, and the wording of any verbatim quotations.

## Choose the workflow

- **Discover** starts a fresh investigation. Use `lookup` in the project's `research/` or the user-supplied collection to reuse relevant prior findings. Select and verify the evidence before writing it to the plan's `reuse` field.
- **Update** searches developments since a saved investigation. **Audit** investigates omissions and weak support. **Challenge** focuses the Audit plan on counterevidence and plausible alternative explanations. Use `topic` when the user identifies the saved work by topic. [Review workflow](references/research-workflows.md)
- **Trace** follows a claim or source through citations, revisions, origins, and counterevidence. **Connect** links evidence across investigations and identifies new research paths. Use `trace` and `export`. **Timeline** prioritizes dated events and uses its dedicated report view. [Evidence and export](references/research-workflows.md)
- Continue a pending question from its checkpoint or saved file. For a due monitoring invocation, use `monitor-run` with its watch configuration. A persistent host can run `monitor-watch`. [Monitoring](references/research-workflows.md)

## Investigate

1. Define the question, scope, time window, and budget. Name the planned dimensions and turn each material part into a lead with a concrete question, a reason, and its dimension. Mark leads `high` when they could establish, overturn, or materially qualify the answer. Include promising adjacent questions when they could expose evidence the user would otherwise miss.
2. Before searching, write a plan and run `node <script> start <plan.json> <new-checkpoint-dir>`. Honor user limits, including search, time, and source limits. Use a sibling checkpoint directory so the final output directory stays available for `finish`. Read `decision.next_lead_id`, `next_round`, and `decision.remaining_searches` from the result before making the next tool call.
3. Investigate the selected lead using the available public-web tools. When multiple dimensions can be researched independently, set `parallelism` in the plan and use `batch`. Submit the independent queries together when the host supports grouping. Keep evidence attributable and commit the batch with `record-batch`. For sequential work use `record`. Use `channel-plan` for overlooked communities and the [source routes](references/research-workflows.md) for full text, scholarly references, and archive captures. Count each submitted query, including provider lookups and individual searches in a group. When the search budget is empty, follow existing links within the remaining round budget.
4. Use newly inspected evidence to identify questions the user could have missed, such as an alternative approach, disagreement, dependency, or follow-up change. Save useful questions as child leads with the source IDs that revealed them. Check each finding against the cited source, reuse existing IDs, and treat accounts derived from the same record as a shared evidentiary basis. Keep uncertainty and publication, event, and access dates distinct.
5. After each round, record the queries, sources, findings, child leads, and outcome. Classify each finding against existing findings, link related IDs, and supply an origin URL for claimed independent corroboration. Record alternate source routes and their outcome in `route_attempts`. Record exact excerpts and locators for consequential claims. Use `frontier <checkpoint-dir> --full` if the compact result omits evidence or IDs needed to make that judgment. Mark a lead `resolved` only with explicit finding IDs and a reason that explains how they answer it. Use `pending` if a viable route remains, `blocked` for an access barrier, and `excluded` with a scope reason. Follow the decision printed after recording.
6. When the tool emits `decision.stop_kind`, write a synthesis explaining the evidence obtained and why exploration stopped. If the remaining lead requires a new query and no searches remain, record `search_limit` at finish. Use `user_limit` for a time, cost, or source limit imposed outside the script. Surface important unresolved questions. If the research could not collect evidence, save the attempted routes and blocker in the result so a follow-up can reopen the leads.

## Save new research

Read `frontier <checkpoint-dir> --full` to synthesize the evidence and gaps. Write the [finish draft](references/research-frontier.md) with `report.labels` in the requested output language. Add the timeline, conflicts, evidence-backed entity links, and compared excerpts as applicable. Distinguish chronology and causal hypotheses. For Audit and Update, run `review-preview` and use the results in the synthesis. Run `node <script> finish <checkpoint-dir> <draft.json> <new-output-directory>`. Use the user's path if supplied. Otherwise use a new directory under `research/`. Surface the main report, the saved investigation, and relevant views or review results printed by the script.

## Continue saved research

1. For an unfinished checkpoint, run `node <script> frontier <checkpoint-dir>` and continue with the selected lead and next round. For a completed bundle, run `node <script> read <research.json>` before searching. If the input is missing, ambiguous or unsupported, tell the user what you need to continue.
2. Start a new run with `node <script> start <plan.json> <new-checkpoint-dir> <research.json>`. Use `leads` for new follow-up questions and `reopen_lead_ids` for blocked leads with a new route. Pending leads carry forward. Read prior rounds to avoid repeating stalled routes unless the new question requires an updated search. Reuse prior source IDs in findings and record new evidence or corrections separately.
3. Follow the investigation workflow. At finish, use the `report` translation fields for inherited text as needed. Save into a new directory and tell the user what evidence was reused, what was newly found, and where the new artifacts are.
