# S2 verification

Recorded on 16 December 2026 from the synthetic packet `PF-PROT-001`. The kernel was not deployed.

## Commands

`npm test` ran the `node:test` files named in `package.json`.

```text
ℹ tests 44
ℹ suites 0
ℹ pass 44
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1523.706
```

`npm run lint` (`eslint src/**/* tests/engine/evaluatePacket.test.js`) exited 0 with no findings.

`npx forge lint` exited 0 and printed `No issues found.` The Forge CLI also warned that local version 16.0.0 is behind 16.1.0. That warning is not an app finding.

## Gates

The 44 passing tests are the eight gates below. Counts are the `test()` cases in each file.

| Gate | What it locks | Tests | Files |
| --- | --- | --- | --- |
| V1 | Schema files, fixture file set, document validation, identifier uniqueness, `synthetic_demo`, reference resolution, contract tokens | 7 | `tests/structural-validation/schemaIntegrity.test.js` |
| V2 | Working volume, rpm agreement, finite numbers, null versus zero, `U/mL` assay lock, nameplate quotient is not a threshold | 6 | `tests/unit-consistency/unitAndDimensional.test.js` |
| V3 | Provenance, oracle isolation, unapproved criteria metadata, scenario oracle alignment, S1 rows stay `not_calculated` | 5 | `tests/scenario-integrity/scenariosAndRules.test.js` |
| V4 | Packet validation, zero versus absence, oracle isolation, nine-formula registry | 4 | `tests/engine/s2Foundation.test.js` |
| V5 | Whitelist conversion, temperature difference, rotation aliases, rejected units, molar mass, basis mismatch | 6 | `tests/engine/unitsAndBasis.test.js` |
| V6 | MECH-01/02, OXY-01/02/03, BIO-01/02/03, THERM-01, including the S1 fixtures | 8 | `tests/engine/mechanical.test.js`, `oxygen.test.js`, `performance.test.js`, `thermal.test.js` |
| V7 | Cross-scale comparison and the five coverage axes on scenarios A–D | 2 | `tests/engine/compareAndQuality.test.js` |
| V8 | Packet orchestration, fingerprints, nameplate guard, ambiguous selection, slice-less selection, cohort method | 6 | `tests/engine/evaluatePacket.test.js` |

V1 through V8 sum to 44. All 44 passed.

## Scenario A–D

Each scenario was evaluated twice with `asOf: null`. The two report fingerprints matched. Every result fingerprint is 64 lowercase hex characters. Packet diagnostics were empty. `engineVersion` is `2.0.0`, `dataClass` is `synthetic_demo`, `humanReviewDisposition` is `pending_human_review`, and `engineeringCompatibility.status` is `undetermined`.

Each report has 21 results: 4 `calculated`, 2 `not_applicable`, 15 `missing_inputs`.

The four calculated results are the same in A–D because they use the pilot and manufacturing vessels, not the slice:

| Formula | Context | Value | Unit | Result SHA-256 |
| --- | --- | --- | --- | --- |
| `specific_power_input` | `VES-PILOT-500L` | `1142.857142857143` | `W/m3` | `a7d70d375673afd64e7d8beb67a510f8924129aa309888de93a1ee80e9a788d1` |
| `specific_power_input` | `VES-MFG-10000L` | `2142.8571428571427` | `W/m3` | `edc6f457e396a83c4337963f02121920c75ace3aa35e0adade7f2d9569a98a83` |
| `impeller_tip_speed` | `VES-PILOT-500L` | `1.6964600329384885` | `m/s` | `d63bbeec450fc4b0f16a267f494d4413da208d3ce121777011c80e13c311cb8b` |
| `impeller_tip_speed` | `VES-MFG-10000L` | `2.827433388230814` | `m/s` | `8cfe6423aca39c8ec50af904453280677236f586eb67c7b040ecd92dc34f7400` |

`volumetric_mass_transfer_coefficient` on both vessels is `not_applicable` with `FORMULA_NOT_ADOPTED`.

Shared comparisons:

- Nameplate quotient `20` `m3/m3`, basis `nominal_nameplate`, role `label_ratio`. `isWorkingVolumeComparison` is false and `isCriterion` is false.
- Working volume `0.35` to `7` m³. Delta `6.65`. The emitted ratio serializes as `20`. Basis `working_volume`.
- Nominal volume `0.5` to `10` m³. Delta `9.5`. The emitted ratio serializes as `20`. Basis `nominal_nameplate`.

The two ratios are not the same comparison. The deltas and bases differ.

Report SHA-256, repeated calls stable:

| Scenario | `manufacturingSliceId` | Report SHA-256 |
| --- | --- | --- |
| A | `A` | `209710f077093a211d1d48f8a0f78d53368a31affe6f6940c148413a8b3b80d6` |
| B | `B` | `e15d5290f66186e225a4b30b19c03394c92a3bea0a211f3219900d2b8c4178c9` |
| C | `C` | `afc06d68943935aa99151f1c901b60837a8f1c90bb308150b8a6160cb1c061cc` |
| D | `null` | `74d35bf5bb21acbec95f7fc6971077a4a3e232684c1787edbeeb30e7764bb2c4` |

### Coverage counts

Applicable count, then `present_usable` / `missing` / gaps. `invalid`, `incompatible`, and `not_applicable` were 0 in every cell below.

| Dimension | A | B | C | D |
| --- | --- | --- | --- | --- |
| `biological_and_process_robustness` | 10; 3 / 7; 7 gaps | same as A | same as A | same as A |
| `bioreactor_engineering_compatibility` | 17; 8 / 9; 9 gaps | 17; 6 / 11; 11 gaps | 17; 7 / 10; 10 gaps | 17; 4 / 13; 13 gaps |
| `feedstock_and_material_robustness` | 3; 3 / 0; 0 gaps | same as A | same as A | same as A |
| `downstream_compatibility` | 4; 3 / 1; 1 gap | same as A | same as A | same as A |
| `industrial_and_economic_feasibility` | 4; 0 / 4; 4 gaps | same as A | same as A | same as A |

Feedstock observations are `510`, `470`, and `540`. `causalLinkToPilotOutcomes` and `processFailure` stay null. No TEA number is present. The industrial gaps are `utility_demand`, `cycle_time`, `throughput`, and `cost_or_tea`.

Scenario notes from the same run:

- A. Slice cooling duty `70000` W, basis `vessel_duty`, role `reported_evidence`. Pilot cooling duty `4000` W on the same basis and role. Heat difference on `SLICE-A` is `missing_inputs` / `MISSING_INPUT:documented_capacity`. Model duty is missing `U`, area, and `ΔTlm`.
- B. Bioreactor coverage loses two present slots against A: target kLa and declared OTR are null, and null is not zero. Slice B cooling duty remains `70000` W `vessel_duty`.
- C. Slice C cooling duty value is null, unit `W`, basis `not_applicable`, role `reported_evidence`. Capacity is not inferred from the 10 m³ vessel. Bioreactor present count is 7.
- D. No manufacturing slice is selected. Target oxygen and heat formulas run without slice measurements and stay `missing_inputs`. Coverage for those fields is `missing`, not a Scenario D label. Bioreactor present count is 4, which is the mechanical descriptors on the two vessels. Pilot cooling duty `4000` W remains reported evidence. The manufacturing vessel is not given a slice cooling row.

## Open S2 boundaries

These are current contract boundaries, not failed tests.

- `vessel_duty` stays `reported_evidence` with `formulaCalculated` not applied. It is not coerced into `rated_duty`, so THERM-01 does not subtract it from a demand that is also absent.
- The kLa correlation remains `not_adopted`. Declared kLa can be present while the formula result is `not_applicable` / `FORMULA_NOT_ADOPTED`.
- Every criterion on `DB-DEMO-PF-PROT-001` has `threshold: null` and `approval.state` `synthetic_demo_not_approved`. Engineering compatibility is `undetermined`.
- Human review is `pending_human_review`. The kernel does not emit an approval, a readiness word, or a cooling margin.
- S1 performance-result rows remain `not_calculated`. The engine results above are a separate `2.0.0` report.
- A cohort still needs an explicit `analyticalMethod` on the run or measurement. The pilot fixture does not carry that field, so an explicit cohort of those runs stays `missing_inputs` until the method is recorded. `runRole` is read from the run and is not invented.
- OXY-01, OXY-02, BIO-01, BIO-02, and the thermal model stay `missing_inputs` on this fixture because saturation, dissolved oxygen, specific uptake, biomass, clocks, substrate consumed, `U`, area, and `ΔTlm` are not in the packet.
