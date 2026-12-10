# Omni Research verification

| Requirement | Workflow | Expected result | Check |
| --- | --- | --- | --- |
| Save and resume | Save cited research, then load and extend it in a separate process | Prior source IDs and evidence remain usable, previous snapshot is intact | `research-bundle.test.mjs` |
| Version independently | Read a supported schema from an older producer and reject an unknown schema | Readers use the format version for compatibility | `research-bundle.test.mjs` |
| Keep evidence valid | Save with a missing source ID, or reuse a saved output directory | Invalid saves fail and the original output is intact | `research-bundle.test.mjs` |
| Work in Codex | Install the packaged plugin, investigate a public-web question, and follow a saved lead in a fresh session | Both sessions use the installed skill and persist verifiable sources and a report | Codex end-to-end check |
