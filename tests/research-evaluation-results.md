# Matched Codex pilot

Both arms investigated how the SI kilogram was redefined and how mass calibration remained continuous. The run date was December 11, 2026, with March 31, 2026 as the research cutoff. Both arms used Codex CLI 0.170.0, `gpt-6.2-sol`, low reasoning effort, native live public web search, and a budget of six search queries. The source rubric was withheld from the prompts. [Question and rubric](research-evaluation-cases.json)

| Observed result | Plain Codex | Omni Research development build |
| --- | ---: | ---: |
| Core evidence | 3/3 | 3/3 |
| Indirect evidence | 2/2 | 2/2 |
| Search queries | 5 | 6 |
| CLI-reported input and output tokens | 213,158 | 873,721 |

Both reports covered the redefinition, realization methods, and transition from the prototype to the consensus mass scale. Omni's fourth round followed a lead to the 2014 extraordinary calibration. It quantified the 35 µg offset and traced how the correction affected calibration certificates and determinations of the Planck constant. Plain Codex identified that calibration campaign and gave a shorter account of the transition. [CIPM 2014 meeting report](https://www.bipm.org/documents/20126/34434414/CIPM2014-II-EN.pdf/2b73ddaf-90d3-0ba7-c8aa-7eca402cec39#page=12) · [CIPM 2015 recommendation](https://www.bipm.org/en/committees/ci/cipm/104-_1-2015/resolution-1)

The Windows Codex session could use web search, while its shell rejected Node execution. An external runner passed Codex's drafts to the real bundle commands and used fresh sessions to plan, research, repair, and synthesize. The token counts include cached input and two format repair turns in the successful Omni run. An earlier Omni attempt failed source-kind validation and is excluded from the table. The final synthesis required manual fixes to timeline keys, report labels, line breaks, and one mistyped citation URL before it could be saved. The benchmark runner now supplies the full synthesis format and retains a validation repair turn.

The scored pilot covers one question with one completed result per arm. The implementation reviewer scored both results. Blind review, continued-investigation trials, repeated ten-question evaluation, and direct use of the installed skill remain open for release validation. [Evaluation protocol](CASE_MATRIX.md#matched-comparison-with-plain-codex)
