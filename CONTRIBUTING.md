# Contributing to Omni Research

## Branch and release flow

1. Start from the latest `dev` and create a short-lived branch, for example `codex/research-output`.
2. Push the work branch and open a pull request into `dev`. Squash merge it with a commit message that follows the format below.
3. On the merged `dev` commit, run `node --test`. For release changes, install from the GitHub marketplace using the `dev` ref in a fresh pilot project, run a public-web investigation, resume it from its checkpoint in a fresh session, and continue from the finished `research.json`. Run the matched Codex comparisons when changing exploration behavior. [Evaluation cases](tests/CASE_MATRIX.md)
4. After validation, open a `dev` → `main` pull request and use a merge commit so future releases share the same history. The `main` ruleset requires a pull request.
5. Tag the merged `main` commit after checking that the manifest version and both README install commands match the release. Attach the matching pilot ZIP to the GitHub release and verify installation from the published Git tag.

Use repeated paired comparisons before claiming an improvement in exploration. Review core and indirect discovery, evidence support, and search cost under matched conditions. [Evaluation protocol](tests/CASE_MATRIX.md#matched-comparison-with-plain-codex)

## Commit messages

Use `type(scope): summary` or `type: summary`. Write the type and optional scope in lowercase English, and write the summary and any body in English. Use types such as `feat`, `fix`, `docs`, `test`, `refactor`, or `chore`.

```text
feat(pilot): add project-scoped installation
docs: describe the research output files
fix(storage): preserve citations when resuming a saved investigation
```
