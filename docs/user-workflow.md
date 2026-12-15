# User workflow (S0)

**Data class:** `synthetic_demo`  
**Worked example:** campaign `PF-PROT-001`

This workflow is how the three personas move through the synthetic assessment. It describes the evidence packet. It does not operate a fermenter and it does not call Jira.

## Personas

| Persona | Job in the workflow |
| --- | --- |
| Pilot fermentation scientist | Owns run sheets, endpoint activity in `U/mL`, and the refusal to convert activity into `g/L` |
| Scale-up process engineer | Owns vessel fixtures, the pilot-to-manufacturing pair, and the engineer-selected criteria |
| MSAT reviewer | Owns the read-out of scenario status and the handoff to engineering review |

## Jobs to be done

- The scientist wants the three pilot runs to stay comparable: same vessel, same feedstock lot, same operating frame, activity still in `U/mL`.
- The engineer wants each criterion to name its unit, its applicability, and the fact that no numeric limit is declared.
- The reviewer wants Scenario A, B, C, and D to say whether the scoped question can be reviewed.

## Eight-step workflow

### Step 1. Frame the campaign

Create the assessment identity `PF-PROT-001`. Set `dataClass` to `synthetic_demo`, `validatedIndustrialBenchmark` to false, and `supportsProcessAuthority` to false. Name the primary pair: source `VES-PILOT-500L`, target `VES-MFG-10000L`, context `VES-LAB-005L`.

### Step 2. Lock host, product, and assay

Record host `HOST-DEMO-BS-001` as an engineered *Bacillus subtilis* production-strain concept. The strain designation `DEMO-BS-PROT-01` is a `synthetic_demo` label. Genotype stays null. Record product `PROD-DEMO-PROT-001` as extracellular protease. Lock `primaryAssayBasis` to `enzyme_activity` and `primaryAssayUnit` to `U/mL`. Leave `massToActivityConversionFactor` null and leave product mass concentration absent.

### Step 3. Attach vessel fixtures

Record each vessel’s nominal litre label and its cubic-metre nominal, total, and working volumes. Working volume must be less than or equal to total volume. Rotational speed, if stored both as `1/s` and `1/min`, must satisfy rpm = rps × 60. Power number and fluid density stay null in this fixture so an estimated power path cannot silently run.

### Step 4. Attach runs

Attach laboratory run `RUN-LAB-001` as context. Attach `RUN-PILOT-001`, `RUN-PILOT-002`, and `RUN-PILOT-003` on `VES-PILOT-500L` in comparability group `PILOT-FRAME-001`, all using feedstock lot `FS-LOT-DEMO-001`. Endpoint protease values are activities in `U/mL`. Residual substrate, when present, is `substrate_mass_concentration` in `g/L`, which is numerically equal to `kg/m3` and is not a protease titer. Clock start and end stay null.

### Step 5. Attach materials and downstream

Attach lots `FS-LOT-DEMO-001`, `FS-LOT-DEMO-002`, and `FS-LOT-DEMO-003` with certificate assays. Attach downstream profile `DSP-DEMO-PROT-001` with stage names only. Operating conditions stay null. Processing capacity stays an explicit null.

### Step 6. Select the design basis

The engineer selects criteria on `DB-DEMO-PF-PROT-001`. Each criterion records source `synthetic_demo_engineer_selection`, a rationale, a unit, applicability, a null threshold, `universalThreshold: false`, and approval state `synthetic_demo_not_approved`. Nine criteria point at later calculations. Two evidence watches cover feedstock and downstream. The nameplate quotient 20 m³/m³ is stored as a label ratio, not as a criterion.

### Step 7. Review dimensions and status

Read the five dimensions: Mixing and power, Oxygen transfer, Heat removal, Activity-basis performance, and Feedstock and downstream fit.

| Scenario | Scope | Status |
| --- | --- | --- |
| A | Mixing, oxygen, heat, activity | `READY_FOR_ENGINEERING_REVIEW` |
| B | Oxygen, with target kLa and OTR null | `INSUFFICIENT_EVIDENCE` |
| C | Heat, with target cooling duty null | `INSUFFICIENT_EVIDENCE` |
| D | Feedstock variability and null downstream capacity | `CONDITIONAL` |

Calculation rows remain `not_calculated`. The status describes evidence slots, not computed scale-up results.

### Step 8. Hand off

Give the packet to engineering review. Repeat the boundary: ScaleGate evidence-completeness labels do not approve a process, set an operating limit, release a batch, or establish a validated industrial benchmark.

Expected-finding oracles in `sample-data/expected-findings.json` are test-only. They are not evidence in this handoff.
