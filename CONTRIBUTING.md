# Contributing to Omni Research

## Branch and release flow

1. Start from the latest `dev` and create a short-lived branch, for example `codex/research-output`.
2. Push the work branch and open a pull request into `dev`. Squash merge it with a commit message that follows the format below.
3. On the merged `dev` commit, run `node --test tests/research-bundle.test.mjs`. For release changes, install the package in a fresh pilot project, run a public-web investigation, and resume it in a fresh session from `research.json`.
4. After validation, open a `dev` → `main` pull request and use a merge commit so future releases share the same history. The `main` ruleset requires a pull request.
5. Tag the merged `main` commit after checking the manifest version and attach the matching package to the GitHub release. Mark the `v0.1.0` release as a pre-release.

## Commit messages

Use `type(scope): summary` or `type: summary`. Write the type and optional scope in lowercase English, and write the summary and any body in English. Use types such as `feat`, `fix`, `docs`, `test`, `refactor`, or `chore`.

```text
feat(pilot): add project-scoped installation
docs: describe the research output files
fix(storage): preserve citations when resuming a saved investigation
```
