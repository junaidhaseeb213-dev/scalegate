# ScaleGate product charter (S0)

**Data class:** `synthetic_demo`  
**Schema version:** `s1.0.0`  
**Campaign:** `PF-PROT-001`

ScaleGate is a Jira-context product for precision-fermentation scale-up readiness. This charter is the S0 contract for a synthetic demonstration. It does not qualify a process.

The demonstration scenario is an engineered *Bacillus subtilis* production-strain concept, strain label `DEMO-BS-PROT-01`, making an extracellular protease in aerobic submerged fed-batch culture. Vessel labels are a 5 L laboratory context fixture (`VES-LAB-005L`), a 500 L pilot source (`VES-PILOT-500L`), and a 10,000 L manufacturing target (`VES-MFG-10000L`). The primary question is the pilot-to-manufacturing evidence review. The laboratory fixture supplies context.

`DEMO-BS-PROT-01`, the three volumes, and every numeric fixture value are `synthetic_demo`. They are illustrative demo assumptions. They are not validated industrial benchmarks, qualified nameplates, or universal thresholds.

## Product contract

ScaleGate shows whether the evidence selected for a scale-up review is present, absent, or internally inconsistent, and it keeps the provenance of every number visible.

Readiness in this contract is evidence completeness for a human engineering review. The primary protease assay basis is enzyme activity in `U/mL`. Mass concentration in `g/L` stays a separate quantity. No conversion factor between them is stored or implied.

A later deterministic engine may calculate the candidates in [calculation-register.md](calculation-register.md). This S0/S1 set does not execute those calculations. Contextual narrative, if added later, may only discuss evidence the deterministic layer has already classified.

## Five assessment dimensions

| Id | Dimension | What the reviewer looks at in this demo |
| --- | --- | --- |
| `DIM-MIXING` | Mixing and power | Declared impeller diameter, rotational speed, ungassed power, and working volume |
| `DIM-OXYGEN` | Oxygen transfer | Declared kLa, OTR, and OUR evidence |
| `DIM-HEAT` | Heat removal | Declared cooling duty |
| `DIM-ACTIVITY` | Activity-basis performance | Endpoint activity in `U/mL` on comparable pilot runs |
| `DIM-MATERIALS` | Feedstock and downstream fit | Feedstock certificate spread and downstream capacity |

Scenario A reviews the first four dimensions. Scenario D reviews the fifth. Statuses are per scenario scope. A ready mixing-and-oxygen packet does not close the materials question.

## Readiness statuses

| Status | Rule in this demo |
| --- | --- |
| `INSUFFICIENT_EVIDENCE` | A selected physical-evidence slot for that scenario is null, so the question has nothing to review. Scenario B (target kLa and OTR) and Scenario C (target cooling duty) use this status. |
| `CONDITIONAL` | Some evidence in the scope is present and a declared incompleteness remains. Scenario D has differing feedstock assays and a null downstream capacity. |
| `READY_FOR_ENGINEERING_REVIEW` | Every required slot in the scenario scope holds a finite `synthetic_demo` value. Scenario A uses this status for mixing, oxygen, heat, and activity. |

`READY_FOR_ENGINEERING_REVIEW` means the scoped slots are populated. It does not mean a calculation ran, a limit was met, or a plant trial is authorized. Performance results in this fixture stay `not_calculated`.

## Non-authority boundary

ScaleGate evidence-completeness labels do not approve a process, set an operating limit, release a batch, or establish a validated industrial benchmark.

The same boundary applies to every record in `sample-data/`: `validatedIndustrialBenchmark` is false and `supportsProcessAuthority` is false. Design-basis thresholds are null. `universalThreshold` is false. Approval state is `synthetic_demo_not_approved`.

## Assay lock

The campaign primary assay basis is `enzyme_activity` and the primary assay unit is `U/mL`. Performance results repeat `primaryAssayUnit: "U/mL"` and keep `massConcentrationValue` null, `massConcentrationUnit: "g/L"`, and `conversionFactor` null. Substrate mass concentrations may use `g/L` because they describe residual substrate, not protease mass.

## Stage boundary

S0 and S1 deliver this charter, the supporting documents, JSON Schemas, the synthetic fixture, and Node tests. They do not change `manifest.yml` or the Forge runtime under `src/`. Calculation engines, AI or LLM resolvers, Rovo, Jira or Confluence API calls, and scale-up prediction models are outside this stage.

Related documents: [problem-definition.md](problem-definition.md), [user-workflow.md](user-workflow.md), [assumptions-and-boundaries.md](assumptions-and-boundaries.md), [scale-up-design-basis.md](scale-up-design-basis.md).
