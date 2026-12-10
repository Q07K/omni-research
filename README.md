# Omni Research

[한국어](README.ko.md)

**Version `v0.1.0` · GitHub pre-release**

Omni Research is a standalone Codex plugin for following leads across the public web. It records what you found, which sources support it, what changed over time, and what you can investigate next. A fresh Codex session can continue from the saved data.

## Install in a new pilot project

You need Git, Codex CLI, and Node.js 18 or later. The project setup was tested with Codex CLI `0.170.0`.

1. Download [`omni-research-v0.1.0-new-project.zip`](https://github.com/Q07K/omni-research/releases/download/v0.1.0/omni-research-v0.1.0-new-project.zip) and extract it into a **new, empty folder**. Keep `.agents/` and `.codex/` at that folder's root.
2. Open a terminal in the extracted folder and run:

   ```sh
   git init
   codex --search
   ```

3. When Codex asks about trusting the folder, approve the new pilot project, then exit that first session. Install the plugin and start a new session:

   ```sh
   node scripts/install-pilot.mjs
   codex --search
   ```

4. Select the Omni Research skill or begin a prompt with `$omni-research`.

The installer caches the plugin locally and switches its user-level setting to disabled. The included `.codex/config.toml` enables it inside the pilot. Other projects would need their own explicit opt-in. See the [Codex packaging guide](https://developers.openai.com/plugins/build/plugins#enable-or-disable-a-plugin-for-a-repo) for project settings.

## What you get

| File | Use |
| --- | --- |
| `report.md` | Read the findings, cited sources, timeline, conflicting evidence, open leads, and why the pass ended. |
| `research.json` | Continue in a fresh session. It stores the question, source IDs, findings, events, open leads, `plugin_version` (`0.1.0`), and `schema_version` (`1`). |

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

`v0.1.0` was verified in Codex with a live public-web investigation and a fresh-session continuation. The pilot is intended for 1–2 weeks of real use before reviewing a `v1.0.0` release. Please include the version, prompt, relevant output excerpt, and steps when [reporting an issue](https://github.com/Q07K/omni-research/issues/new).

See the [contribution guide](CONTRIBUTING.md) for the `dev` and `main` workflow. To run the local tests:

```sh
node --test tests/research-bundle.test.mjs
```
