# Scale-up design basis (S1)

**Id:** `DB-DEMO-PF-PROT-001`  
**Data class:** `synthetic_demo`  
**Campaign:** `PF-PROT-001`

The design basis is a set of engineer-selected criteria. It is not a table of universal thresholds. Every criterion in the fixture has:

| Field | Value in this fixture |
| --- | --- |
| `source` | `synthetic_demo_engineer_selection` |
| `rationale` | States what evidence is being reviewed and ends with “No numeric limit is declared.” |
| `unit` | The result or watch unit from the dictionary |
| `applicability` | `pilot_to_manufacturing`, `pilot_runs`, or `feedstock_and_downstream` |
| `threshold` | null |
| `universalThreshold` | false |
| `approval.state` | `synthetic_demo_not_approved` |
| `approval.approverRef` | null |
| `approval.approvedAt` | null |
| `dataClass` | `synthetic_demo` |

`validatedIndustrialBenchmark` is false. Nothing in this file has been approved for manufacture.

## Vessels named by the basis

| Role | Id | Nominal label |
| --- | --- | --- |
| Context | `VES-LAB-005L` | 5 L |
| Source | `VES-PILOT-500L` | 500 L |
| Target | `VES-MFG-10000L` | 10,000 L |

`nominalNameplateQuotient` is 20 `m3/m3` with basis `nominal_nameplate`. The note on the quotient says it is a label ratio, not a working-volume ratio and not a scale-up criterion. No criterion uses that quotient as a limit.

## Dimensions

| Id | Name | `universalThreshold` |
| --- | --- | --- |
| `DIM-MIXING` | Mixing and power | false |
| `DIM-OXYGEN` | Oxygen transfer | false |
| `DIM-HEAT` | Heat removal | false |
| `DIM-ACTIVITY` | Activity-basis performance | false |
| `DIM-MATERIALS` | Feedstock and downstream fit | false |

## Calculation criteria

These nine rows point at the register. They select evidence to review. They do not store a passing band.

| Criterion | Calculation | Unit | Applicability |
| --- | --- | --- | --- |
| `CRIT-PV` | `specific_power_input` | `W/m3` | `pilot_to_manufacturing` |
| `CRIT-TIP` | `impeller_tip_speed` | `m/s` | `pilot_to_manufacturing` |
| `CRIT-KLA` | `volumetric_mass_transfer_coefficient` | `1/s` | `pilot_to_manufacturing` |
| `CRIT-OTR` | `oxygen_transfer_rate` | `mol/m3/s` | `pilot_to_manufacturing` |
| `CRIT-OUR` | `oxygen_uptake_rate` | `mol/m3/s` | `pilot_to_manufacturing` |
| `CRIT-PROD` | `volumetric_productivity` | `U/mL/h` | `pilot_runs` |
| `CRIT-YIELD` | `fermentation_yield` | `U/g` | `pilot_runs` |
| `CRIT-VAR` | `batch_variability` | `1` | `pilot_runs` |
| `CRIT-HEAT` | `heat_removal_comparison` | `W` | `pilot_to_manufacturing` |

`CRIT-YIELD` uses `U/g` as activity per gram of substrate. It does not authorize a factor from protease `g/L` to `U/mL`.

## Evidence watches

| Criterion | Kind | Unit | Why it exists |
| --- | --- | --- | --- |
| `CRIT-FEED-WATCH` | `evidence_watch` | `g/kg` | Review lot-to-lot certificate differences. `calculationId` is null |
| `CRIT-DSP-WATCH` | `evidence_watch` | `m3/s` | Review whether downstream processing capacity is present. `calculationId` is null |

Both watches sit on `DIM-MATERIALS` with applicability `feedstock_and_downstream`.

## How status uses the basis

The basis does not contain readiness strings. Scenario rules live in the charter and are checked against the oracle:

- Scenario A can be `READY_FOR_ENGINEERING_REVIEW` only for mixing, oxygen, heat, and activity, and only when those evidence slots are finite.
- Scenario B is `INSUFFICIENT_EVIDENCE` when target kLa and OTR are null.
- Scenario C is `INSUFFICIENT_EVIDENCE` when target cooling duty is null.
- Scenario D is `CONDITIONAL` when feedstock assays differ and downstream capacity is null.

A criterion with a null threshold is still a valid criterion. The review question is whether the evidence needed to discuss it is present.
