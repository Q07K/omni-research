# Omni Research

<img src="plugins/omni-research/assets/omni-research-icon.png" alt="Omni Research logo" width="96" height="96">

[한국어](README.ko.md)

**Release `v0.2.0`**

Omni Research is a standalone Codex plugin for following leads across the public web. It records what you found, which sources support it, what changed over time, and what you can investigate next. A fresh Codex session can continue from the saved data.

## Install from the GitHub marketplace

You need Git, Codex CLI, and Node.js 18 or later. The commands install `v0.2.0` and were verified with Codex CLI `0.170.0`.

```sh
codex plugin marketplace add Q07K/omni-research --ref v0.2.0
codex plugin add omni-research@omni-research-marketplace
```

Open a new Codex chat with web search enabled. In the CLI, start it with `codex --search`. Select the Omni Research skill or begin a prompt with `$omni-research`.

In the Codex app, select **Add plugin marketplace**, enter `Q07K/omni-research` as the source and `v0.2.0` as the Git ref, then install **Omni Research** from that marketplace. [Adding a marketplace in Codex](https://github.com/openai/community-plugins#add-it-to-codex)

Installation enables the plugin in your local Codex user settings. To use it only in a particular project, disable it in your user settings and enable it in that trusted project's `.codex/config.toml` using `[plugins."omni-research@omni-research-marketplace"]` with `enabled = true`. [Project settings](https://developers.openai.com/plugins/build/plugins#enable-or-disable-a-plugin-for-a-repo)

## What you get

| File | Use |
| --- | --- |
| `report.md` | Read the findings, cited sources, timeline, conflicting evidence, open leads, and why the pass ended. |
| `research.json` | Continue in a fresh session. It stores the question, source IDs, findings, events, open leads, and the plugin and schema versions. |

Version `v0.2.0` tracks which source surfaced each new lead, selects the next lead, and saves each round's searches, findings, and decision in a checkpoint directory. Give Codex that directory to resume an interrupted run, or give it a completed `research.json` to start a follow-up. New results use schema 2, and schema 1 results from `v0.1.0` can still be continued. [Exploration and checkpoints](plugins/omni-research/skills/omni-research/references/research-frontier.md)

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
