# Omni Research

<img src="plugins/omni-research/assets/omni-research-icon.png" alt="Omni Research logo" width="96" height="96">

[한국어](README.ko.md)

**Release `v0.5.0`**

For a broad question, ask Omni Research to run two independent researchers in parallel. Each receives a separate Codex session and a share of the search budget. The coordinator checks where their sources overlap, follows up on disagreements and writes one cited report. Worker sessions use additional Codex usage. [Team workflow](plugins/omni-research/skills/omni-research/references/research-team.md)

> $omni-research Investigate HTTP/3 with two parallel researchers. Compare the standards with deployment measurements, then verify where performance can still fall short.

Omni Research is a standalone Codex plugin for following leads across the public web. During the first investigation it looks for counterexamples and overlooked primary records. The report links the evidence and explains how it affects the answer.

Omni Research fills gaps in the initial plan, reserves queries for both checks and can follow newly discovered topics in the same investigation. Unfinished questions remain visible when the budget runs out. Discovery results use schema 6. The reader accepts schemas 1–6. [First-pass workflow](plugins/omni-research/skills/omni-research/references/research-frontier.md#first-pass-discovery)

## Install from the GitHub marketplace

You need Git, Codex CLI, and Node.js 18 or later. The commands install `v0.5.0`.

```sh
codex plugin marketplace add Q07K/omni-research --ref v0.5.0
codex plugin add omni-research@omni-research-marketplace
```

Open a new Codex chat with web search enabled. In the CLI, start it with `codex --search`. Select the Omni Research skill or begin a prompt with `$omni-research`.

In the Codex app, select **Add plugin marketplace**, enter `Q07K/omni-research` as the source and `v0.5.0` as the Git ref, then install **Omni Research** from that marketplace. [Adding a marketplace in Codex](https://github.com/openai/community-plugins#add-it-to-codex)

Installation enables the plugin in your local Codex user settings. To use it only in a particular project, disable it in your user settings and enable it in that trusted project's `.codex/config.toml` using `[plugins."omni-research@omni-research-marketplace"]` with `enabled = true`. [Project settings](https://developers.openai.com/plugins/build/plugins#enable-or-disable-a-plugin-for-a-repo)

## What you get

| File | Use |
| --- | --- |
| `report.md` | Read the findings, cited sources, timeline, conflicting evidence, open leads, and why the pass ended. |
| `research.json` | Continue in a fresh session. It stores the question, source IDs, findings, events, open leads, and the plugin and schema versions. |

Since `v0.2.0`, Omni Research tracks which sources surfaced each lead and saves each round's searches, findings, and decision. Give Codex the checkpoint directory to resume an interrupted run, or give it a completed `research.json` to start a follow-up. A saved `v0.2.0` example shows three rounds of SI kilogram research, a follow-up lead, and the stop reason. [Report](examples/si-kilogram-frontier/report.md) · [Schema 2 JSON](examples/si-kilogram-frontier/research.json)

Version `v0.3.0` reserves rounds for untried leads and records evidence for resolved leads. Audit checks gaps, source independence, and counterevidence. Update compares newly published material, older material found late, and changed passages, then links changes to earlier findings. Both workflows save `review.json`. [Research workflows](plugins/omni-research/skills/omni-research/references/research-workflows.md)

`v0.4.0` added scholarly citation search, web and full-text connectors, community-specific queries, and batches of up to eight independent research branches. Use topic lookup and trace to connect cited entities, dated relationships, and claims across investigations. Each finished investigation also saves separate timelines, contradictions, and open questions. [Discovery and evidence workflows](plugins/omni-research/skills/omni-research/references/research-workflows.md)

Run configured updates on demand, through a scheduler, or with the persistent watcher. It saves dated reviews and resumes interrupted work. These features were introduced in schema 5. [Monitoring and saved data](plugins/omni-research/skills/omni-research/references/research-workflows.md)

The JSON can drive a timeline or an evidence diagram. This diagram shows a subset of the actual pilot result ([report](examples/si-kilogram/report.md) · [JSON](examples/si-kilogram/research.json)). The first session inspected four sources. The follow-up session read the saved investigation, added two sources, and cited an existing source alongside a new one.

```mermaid
flowchart TD
    Q["Question: How did the kilogram definition change?"] --> R["First investigation · 4 sources"]
    R --> D["2018-11-16 · Redefinition adopted"]
    R --> E["2019-05-20 · New SI definition takes effect"]
    R --> G["Saved lead: How does a Kibble balance realize 1 kg?"]
    G --> J["Read research.json in a fresh session"]
    J --> S2["Reuse S2 · NIST announcement"]
    J --> S5["Add S5 · BIPM practical guide"]
    S2 --> F["Finding: combine force and velocity measurements"]
    S5 --> F
```

## Five prompts to try

1. **Standards history** — `$omni-research Trace the decision and effective dates for the SI kilogram redefinition. Save the evidence and one open lead in research/si-kilogram/.`
2. **Technical decision** — `$omni-research Trace the Redis licensing changes and Valkey's launch. Cite the announcements and independent evidence; save to research/redis-valkey/.`
3. **Claim check** — `$omni-research Find the original source for this claim: [paste claim]. Save supporting and conflicting evidence to research/claim-check/.`
4. **Changes since a date** — `$omni-research Trace the documented changes to [tool] since [date]. Use official release notes and record unresolved changes in research/tool-changes/.`
5. **Continue in a fresh session** — `$omni-research Read research/si-kilogram/research.json, follow one saved lead, and save the continuation in research/si-kilogram-follow-up/.`

## Status and feedback

After 1–2 weeks of pilot use, review stability and compare evidence coverage with plain Codex under matched budgets before deciding on `v1.0.0`. [Evaluation cases](tests/CASE_MATRIX.md)

Include the version, prompt, relevant output excerpt, and steps when reporting a problem. [Report an issue](https://github.com/Q07K/omni-research/issues/new)

Run the local tests from the project root. [Contribution guide](CONTRIBUTING.md)

```sh
node --test
```
