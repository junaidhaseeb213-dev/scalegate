# Dataset documentation (S1)

**Schema version:** `s1.0.0`  
**Data class:** `synthetic_demo`  
**Campaign:** `PF-PROT-001`

All domain numbers are arbitrary fixture constants for internal consistency checks. They are not validated industrial benchmarks, qualified vessel data, or universal thresholds. Strain `DEMO-BS-PROT-01` is a synthetic label. Volumes 5 L, 500 L, and 10,000 L are synthetic fixture labels.

Regenerate is not part of the runtime. The JSON files in `sample-data/` are the fixture. `npm test` checks them. The test command does not install packages.

## File inventory

| File | Contents |
| --- | --- |
| `sample-data/campaign.json` | Campaign `PF-PROT-001`, assay lock `U/mL`, nameplate quotient 20 |
| `sample-data/host-product.json` | `HOST-DEMO-BS-001`, `PROD-DEMO-PROT-001`, strain `DEMO-BS-PROT-01`, null genotype, null mass-to-activity factor |
| `sample-data/vessel-profiles.json` | `VES-LAB-005L`, `VES-PILOT-500L`, `VES-MFG-10000L` |
| `sample-data/laboratory-runs.json` | `RUN-LAB-001` on the 5 L context vessel |
| `sample-data/pilot-runs.json` | `RUN-PILOT-001`, `RUN-PILOT-002`, `RUN-PILOT-003` on the 500 L vessel, frame `PILOT-FRAME-001`, lot `FS-LOT-DEMO-001` |
| `sample-data/manufacturing-target.json` | Evidence slices A–C for `VES-MFG-10000L`. Not a manufacturing batch |
| `sample-data/feedstock-lots.json` | `FS-LOT-DEMO-001` (510 g/kg, moisture 0.08), `FS-LOT-DEMO-002` (470 g/kg, moisture 0.1), `FS-LOT-DEMO-003` (540 g/kg, moisture 0.07) |
| `sample-data/downstream-profile.json` | `DSP-DEMO-PROT-001`, three stage names, null capacity |
| `sample-data/design-basis.json` | `DB-DEMO-PF-PROT-001`, five dimensions, eleven criteria, null thresholds |
| `sample-data/expected-findings.json` | Test-only oracles `ORACLE-A` through `ORACLE-D` |

Schemas live in `schemas/` and use JSON Schema draft 2020-12. Local `$ref` values point at sibling files. They are not fetched over the network.

## Fixture constants that tests lock

These constants exist so litres, cubic metres, and rpm stay coherent. They are not a geometric scale-up series.

| Fixture | Nominal label | Total m³ | Working m³ | D (m) | N (1/s) | N (1/min) | Power (W) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Lab | 5 L | 0.005 | 0.003 | 0.05 | 5 | 300 | 15 |
| Pilot | 500 L | 0.5 | 0.35 | 0.18 | 3 | 180 | 400 |
| Manufacturing | 10,000 L | 10 | 7 | 0.6 | 1.5 | 90 | 15000 |

Pilot endpoint activities are 120, 150, and 135 `U/mL`. Laboratory endpoint activity is 80 `U/mL`. Power number, fluid density, product mass concentration, downstream capacity, and Scenario B/C gaps are JSON null.

Comparable pilot runs share the vessel, the frame, and lot `FS-LOT-DEMO-001`. Lots 002 and 003 are certificate-only rows for Scenario D.

## Scenarios A–D

| Scenario | Evidence shape | Oracle status | Oracle gaps |
| --- | --- | --- | --- |
| Scenario A | Pilot and target mixing, oxygen, heat, and the three pilot activities are finite | `READY_FOR_ENGINEERING_REVIEW` | none |
| Scenario B | Target kLa and target OTR are null; target OUR and cooling duty stay finite | `INSUFFICIENT_EVIDENCE` | `volumetric_mass_transfer_coefficient`, `oxygen_transfer_rate` |
| Scenario C | Target cooling duty is null; target kLa, OTR, and OUR stay finite | `INSUFFICIENT_EVIDENCE` | `cooling_duty` |
| Scenario D | Three feedstock substrate assays differ; downstream capacity is null | `CONDITIONAL` | `downstream_processing_capacity` |

Scenario A’s scope is Mixing and power, Oxygen transfer, Heat removal, and Activity-basis performance. It does not close Feedstock and downstream fit. Every scenario’s calculation execution oracle is `not_calculated` for all nine calculation ids. The oracle file is the only place these readiness words appear.

## Validation rules

`npm test` implements these rules with the Node test runner and no extra dependencies.

| Rule | Statement |
| --- | --- |
| DATA-001 | Domain ids are unique. Oracle ids are unique. The two sets do not overlap. |
| DATA-002 | Working volume ≤ total volume, both in m³ and greater than zero. Nominal litres match nominal m³ × 1000 within `1e-9`. Stored rpm matches rps × 60. |
| DATA-003 | Every number in a domain file is finite (`Number.isFinite`). A numeric zero is legal only when `valueKind` and `qualityStatus` are both `measured_zero`. `NaN`, `Infinity`, and negative magnitudes on non-signed quantities are rejected. This fixture has no zero magnitudes. |
| DATA-004 | `value: null` requires `valueKind: "absent"` and `qualityStatus: "absent_not_zero"`. `value: 0` requires `valueKind` and `qualityStatus` both `measured_zero`, and does not use `synthetic_unvalidated`. Unknown clocks are null. |
| DATA-005 | Every quantity has `dataClass`, `sourceRef` under `synthetic-fixture://PF-PROT-001/`, `qualityStatus`, `valueKind`, `unit`, and `basis`. Every measurement has an evidence record whose `subjectId` is the measurement id. |
| DATA-006 | `expected-findings.json` is `testOnly` and isolated. Domain objects, including collection roots and `manufacturing-target.json`, do not carry `expectedReadiness`, `expectedEvidenceGaps`, `expectedCalculationExecution`, or `testOnly`, and do not carry ids or string values prefixed with `ORACLE-`, `INSUFFICIENT_EVIDENCE`, `CONDITIONAL`, or `READY_FOR_ENGINEERING_REVIEW`. |
| DATA-007 | Every object with an id has `schemaVersion` `s1.0.0`, `dataClass` `synthetic_demo`, `validatedIndustrialBenchmark` false, and `supportsProcessAuthority` false. |
| DATA-008 | Primary assay unit is `U/mL`. Conversion factors are null. Product mass value is null. Substrate `g/L` stays on `substrate_mass_concentration`. Performance `resultUnit` follows the calculation register. |
| DATA-009 | Each criterion has source, rationale, unit, applicability, null threshold, `universalThreshold` false, and unapproved synthetic metadata. Nine calculation criteria and two evidence watches are present. |
| DATA-010 | Campaign, host, product, strain, vessels, runs, lots, design basis, manufacturing target, and evidence subjects resolve. The nameplate quotient is 20. |

## Known limitations

- The fixture is one campaign and four runs. The manufacturing file has no production batches.
- Declared total volume equals the nominal label in cubic metres. That is a fixture choice. Working volume is the separate liquid-volume field.
- Geometry, speed, power, kLa, OTR, OUR, duty, titer, and lot assays are not a scale-up recommendation and are not mutually calculated.
- kLa has no adopted correlation. OTR is not computed from kLa. OUR rows use basis `offgas_standin`.
- Heat comparison inputs are incomplete even in Scenario A, because no heat-per-oxygen coefficient is supplied and generation is not assembled.
- Three pilot runs do not establish a variability standard.
- Downstream stages have names and null operating conditions. Capacity is null, so Scenario D cannot become ready.
- `READY_FOR_ENGINEERING_REVIEW` has no process authority.
- Expected findings are test oracles. Deleting `expected-findings.json` from the domain story is required; the tests fail if oracle tokens leak into evidence files.
- Forge storage, scopes, and runtime behaviour are unchanged. JSON null is valid in these files and is a known mismatch for a future Key-Value Store mapping.
- `package.json` version `1.1.53`, `@forge/bridge` `7.3.0`, and `@forge/react` `12.5.0` match `package-lock.json`. No `npm install` was run for that alignment.
