# Assumptions and boundaries (S0)

**Data class:** `synthetic_demo`

This register lists what the S0/S1 fixture assumes and what it excludes. Every domain record carries `dataClass: "synthetic_demo"`.

## Assumption register

| Id | Assumption |
| --- | --- |
| A-01 | `VES-LAB-005L` (5 L), `VES-PILOT-500L` (500 L), and `VES-MFG-10000L` (10,000 L) are synthetic fixture labels. Declared total volume in this fixture matches the nominal label in cubic metres. Working volume is smaller and is the volume basis for later volumetric work. |
| A-02 | `DEMO-BS-PROT-01` on host `HOST-DEMO-BS-001` is a synthetic strain label. Genotype is null. The words “engineered production-strain concept” are a classification, not a genetic design. |
| A-03 | Campaign `PF-PROT-001` is aerobic submerged fed-batch extracellular protease, product `PROD-DEMO-PROT-001`. |
| A-04 | The primary assay basis is enzyme activity in `U/mL` on every performance result. |
| A-05 | `massToActivityConversionFactor` and `conversionFactor` are null. Product mass concentration is an explicit null in `g/L` / canonical `kg/m3`. |
| A-06 | The nominal nameplate quotient is 20 m³/m³ from 10 / 0.5. It is a label ratio. It is not a working-volume ratio and not a scale-up criterion. |
| A-07 | Impeller diameters, rotational speeds, powers, kLa, OTR, OUR, cooling duties, activities, and lot assays are arbitrary `synthetic_demo` constants chosen so that unit identities can be tested (rpm = rps × 60, litres = m³ × 1000). They are not recommended setpoints and they do not encode a scale-up rule. |
| A-08 | Three pilot runs share vessel, lot `FS-LOT-DEMO-001`, and frame `PILOT-FRAME-001`. Their endpoint activities differ on purpose. No coefficient-of-variation limit and no minimum sample size are declared. |
| A-09 | Lots `FS-LOT-DEMO-002` and `FS-LOT-DEMO-003` exist so Scenario D can show certificate differences. They are not assigned to the comparable pilot runs. |
| A-10 | Power number and fluid density are explicit nulls. Estimated ungassed power is therefore not calculable from this fixture. |
| A-11 | kLa, OTR, OUR, and cooling duty values that are present are declared evidence slots. They are not outputs of the formulas in the calculation register. |
| A-12 | Manufacturing target slices A, B, and C describe evidence completeness cases. They are not manufacturing batch records. |
| A-13 | Readiness statuses apply per scenario scope. Scenario A does not close the materials dimension. |
| A-14 | Absence is JSON null with `valueKind: "absent"` and `qualityStatus: "absent_not_zero"`. This fixture uses no numeric zero. |
| A-15 | `sample-data/expected-findings.json` is a test oracle. It is not domain evidence. |
| A-16 | Performance results use `status: "not_calculated"`, `reasonCode: "engine_out_of_scope"`, and `formulaVersion: "s2-not-executed"`. |
| A-17 | `package.json` version `1.1.53`, `@forge/bridge` `7.3.0`, and `@forge/react` `12.5.0` match the lockfile. No packages were installed to make them match. |
| A-18 | `1 g/L` of substrate is stored as the same number as canonical `kg/m3` because those scales match. That identity is not a protease activity conversion. |

## Excluded capabilities

- S2 calculation execution and any scale-up prediction, similarity rule, or pass/fail limit
- AI, LLM, or Rovo narration
- Jira and Confluence API calls, issue writes, and Forge runtime changes under `src/`
- Manifest, scope, egress, storage, and deployment changes
- Strain construction, media recipes, feed profiles, and downstream operating conditions
- A universal P/V, tip speed, kLa, OTR, OUR, productivity, yield, variability, or heat-flux threshold
- Treating `READY_FOR_ENGINEERING_REVIEW` as permission to manufacture

## Non-authority boundary

ScaleGate evidence-completeness labels do not approve a process, set an operating limit, release a batch, or establish a validated industrial benchmark.

## Status rules (demo contract)

- Scenario A: required mixing, oxygen, heat, and activity slots are finite → `READY_FOR_ENGINEERING_REVIEW`.
- Scenario B: manufacturing-target kLa and OTR are null → `INSUFFICIENT_EVIDENCE`.
- Scenario C: manufacturing-target cooling duty is null → `INSUFFICIENT_EVIDENCE`.
- Scenario D: feedstock substrate assays differ and downstream capacity is null → `CONDITIONAL`.
