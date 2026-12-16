# S2 architecture

ScaleGate S2 is a pure deterministic kernel. It reads an explicit packet and an explicit selection, then returns an `EvaluationReport` at schema version `2.0.0`. It does not call the Forge SDK, the network, storage, or the clock. `asOf` is used only when the caller supplies it. `src/` does not read `sample-data/expected-findings.json`.

Records stay `synthetic_demo`. The report states that these records have no process authority and do not approve manufacture, a scale-up, or a cooling margin.

## Kernel

Evaluation order is fixed.

1. `src/domain/validatePacket.js` checks campaign identity, references, duplicate ids, assay lock (`U/mL`, null conversion factors), absent-versus-zero quantity rules, and `designBasis.nominalNameplateQuotient` when a design basis is present. A structural error returns a diagnostic report and does not run formulas.
2. `src/domain/units.js` converts a whitelisted unit token to its canonical SI value with `canonical = value * factor + offset`. Lookup is the exact string. Unknown tokens, ambiguous tokens (`C`, `F`, `N`, gauge and absolute pressure spellings), and non-finite values fail closed. `g/kg` and `m3/m3` are not registered. `1 bar` is `1e5 Pa`. Absolute Celsius uses offset `273.15`. A temperature difference does not.
3. `src/domain/basis.js` keeps same-dimension roles apart. Compatible groups are internal to one family: working, nominal, and total volume; shaft or ungassed power versus nameplate or gassed power; enzyme activity versus protein mass; oxygen, substrate, dry biomass, and wet biomass; gauge versus absolute pressure; absolute versus difference temperature; rated duty, calculated duty, and process demand. Assay conversion requires a finite factor, `validated: true`, and a `sourceRef`.
4. `src/engine/measurementSelection.js` resolves one quantity kind inside one context. Zero rows means the input is absent. One row is that measurement. Several rows require `evaluationSelections` to name exactly one candidate id. The first row is not a selection, and the larger value is not preferred. An unresolved set is `AMBIGUOUS_SELECTION` with the candidate ids, status `invalid_inputs`, and `value: null`. Only formulas that consume that input are blocked.
5. `src/engine/registry.js` lists the nine S1 formula ids, dispatches adopted formulas, and computes each result fingerprint.
6. Evaluators in `mechanical.js`, `oxygen.js`, `performance.js`, and `thermal.js` are pure. They do not mutate inputs and do not copy a reported evidence slot into `result.value`.
7. `src/engine/compare.js` returns a delta only after parameter identity, quantity kind, assay, basis, and phase or time context agree. A zero source, a negative value, or an absolute temperature blocks the ratio. The nominal nameplate quotient is a label, not the working-volume comparison.
8. `src/engine/quality.js` scores nothing. Coverage, engineering compatibility, and human review are separate. Uncertainty stays null unless the source record already carries it.
9. `src/engine/evaluatePacket.js` runs the validated selection in a stable formula order, stamps result fingerprints, and assembles the report. `scenarioPacket.js` only builds the synthetic packet and the A–D selection. Scenario D sets `manufacturingSliceId` to `null`. Null is not rewritten to `"D"`.

## Formula registry

`formulaVersion` is `2.0.0`. Registry canonical units stay the S1 tokens. A calculated result may use the basis-specific canonical unit from `units.js`.

| Id | Module | Relation | Required inputs | Registry unit | Adoption |
| --- | --- | --- | --- | --- | --- |
| `specific_power_input` | MECH-01 | Direct quotient of shaft power and working volume. The ungassed correlation `Np·ρ·N³·D⁵` is a separate path and stays missing while `Np` or density is null. | `impeller_power`, `working_volume` | `W/m3` | adopted |
| `impeller_tip_speed` | MECH-02 | `π·D·N` with `N` in `1/s`. An agreeing rpm value is not multiplied again. Several impellers without one `impellerId` are not averaged. | `rotational_speed`, `impeller_diameter` | `m/s` | adopted |
| `volumetric_mass_transfer_coefficient` | — | No correlation is adopted. A declared kLa remains evidence. | none | `1/s` | `not_adopted` |
| `oxygen_transfer_rate` | OXY-01 | `kLa·(C* − CL)`. A declared OTR slot is not copied into the value. | kLa, saturation, dissolved oxygen | `mol/m3/s` | adopted |
| `oxygen_uptake_rate` | OXY-02 | Specific oxygen uptake times biomass. An off-gas stand-in is evidence, not this product. | specific uptake, biomass | `mol/m3/s` | adopted |
| `dissolved_oxygen_balance` | OXY-03 | `dCL/dt = OTR − OUR` only when well-mixed, constant-volume, and negligible net liquid exchange are documented and the regime is not fed-batch. Otherwise the derivative is blocked. A fed-batch case may keep `OTR − OUR` as a signed arithmetic comparison, not a derivative. | upstream OXY-01 and OXY-02 | `mol/m3/s` | adopted, outside the nine S1 ids |
| `volumetric_productivity` | BIO-01 | Three separate results: concentration-change rate `(af − ai) / Δt` (not a true volumetric rate in variable volume), net inventory and its rate when `Vi`, `Vf`, and `Δt` are supplied, and a formation rate only when incoming, removed, and lost activity are documented. | explicit activity and time terms | `U/mL/h` | adopted |
| `fermentation_yield` | BIO-02 | `Y_A/S` from a net-inventory or validated-formation numerator in `U` and verified substrate consumed in mass. Substrate fed alone is not consumed. `U/mL` is not converted to `g/L` or `kg/kg` without a validated factor and `sourceRef`. | numerator basis, substrate consumed | `U/g` (`U/kg` canonical) | adopted |
| `batch_variability` | BIO-03 | Sample mean, sample standard deviation with divisor `n − 1`, and `CV% = 100·SD/mean` only for an explicit cohort with `n ≥ 2`, one assay, one method, one operating mode, and one grouping key. CV% is descriptive. It is not a pass or fail limit. | explicit `cohort` | `1` | adopted |
| `heat_removal_comparison` | THERM-01 | Model duty `Q = U·A·ΔTlm` in W. Plain LMTD is accepted for countercurrent or cocurrent configurations. Equal positive terminals use that terminal and skip the logarithm. Rated duty, calculated duty, and process demand stay separate. | `U`, area, and `ΔTlm` or supported terminals | `W` | adopted |

`1 U/mL = 1e6 U/m3`. Mass concentration in `g/L` is a different quantity. `Vi`, `Vf`, `Δt`, substrate consumed, `U`, area, `ΔTlm`, and process demand are never inferred from vessel volume, a jacket, or a single endpoint.

## Canonical unit registry

Each dimension has one canonical unit. Aliases convert onto it. The kernel does not case-fold or trim tokens.

| Dimension | Canonical unit |
| --- | --- |
| volume | `m3` |
| length | `m` |
| area | `m2` |
| time | `s` |
| frequency | `1/s` |
| power | `W` |
| power density | `W/m3` |
| velocity | `m/s` |
| mass | `kg` |
| mass concentration | `kg/m3` |
| specific mass rate | `kg/(kg*s)` |
| mass volumetric rate | `kg/(m3*s)` |
| molar concentration | `mol/m3` |
| molar rate | `mol/(m3*s)` |
| enzyme activity concentration | `U/m3` |
| enzyme volumetric rate | `U/(m3*s)` |
| enzyme activity amount | `U` |
| enzyme activity rate | `U/s` |
| enzyme yield | `U/kg` |
| temperature, absolute | `K` |
| temperature difference | `delta_K` |
| heat-transfer coefficient | `W/(m2*K)` |
| pressure | `Pa` |
| dimensionless | `1` |

Molar and mass oxygen mix only through the explicit oxygen molar mass `0.0319988 kg/mol`. That constant is refused for substrate mass, dry or wet biomass, protein mass, and enzyme activity.

## Basis guards

`normalizeTypedQuantity` returns a canonical number only when the requested dimension and role agree. A missing required role is `BASIS_REQUIRED`. An unknown role is `UNKNOWN_BASIS`. Cross-group pairs are `BASIS_MISMATCH` or `ASSAY_CONVERSION_BLOCKED`. `vessel_duty` is not in the duty-role groups, so a cooling measurement on that basis stays reported evidence and is not treated as `rated_duty`.

## Result status

| Status | Meaning |
| --- | --- |
| `calculated` | Every consumed input was present, finite, and on a compatible basis. |
| `calculated_with_assumptions` | The arithmetic ran under documented assumptions, as with the constant-volume dissolved-oxygen derivative. |
| `missing_inputs` | A required input is absent. Null is not replaced with zero. |
| `invalid_inputs` | A supplied magnitude is non-finite, negative where the quantity is unsigned, or the selection is ambiguous. |
| `incompatible_basis` | Units or roles cannot be combined. No numerical delta is emitted for an assay or basis mismatch. |
| `not_applicable` | The formula is unknown or not adopted. Declared kLa evidence can still be present while `volumetric_mass_transfer_coefficient` returns `FORMULA_NOT_ADOPTED`. |

Coverage uses a separate vocabulary: `present_usable`, `missing`, `invalid`, `incompatible`, and `not_applicable`. The applicable denominator excludes `not_applicable`. There is no weighted score and no traffic light.

## Fingerprints

The report `inputFingerprint` is the SHA-256 hex digest of canonical JSON for the engine version, formula version, formula order, caller `asOf`, selection, selected vessel and run measurements, and manufacturing slice id. Object keys are sorted. Arrays of objects that all carry a string `id` are sorted by that id. The same selection repeated with `asOf: null` yields the same digest. Changing one consumed input changes the report digest.

Each result `inputFingerprint` is a different SHA-256. Its payload is `formulaId`, `formulaVersion`, `contextId`, normalized inputs sorted by key, and sorted `sourceRefs`. It is 64 lowercase hex characters. It is not equal to the report digest.

## S3 integration contract

S3 may call `evaluatePacket` and store or display the returned `EvaluationReport`. The schema guarantees are `schemaVersion` `2.0.0`, `dataClass` `synthetic_demo`, `engineVersion` `2.0.0`, a 64-hex `inputFingerprint`, the non-authority statement, `humanReviewDisposition` exactly `pending_human_review`, an array of engine results, typed `comparisons`, typed `evidenceCoverage`, and diagnostics. `additionalProperties` is false on the report and on each engine result. Engine-result `uncertainty` is null in this contract. `formulaVersion` is `2.0.0`.

S3 contextual enrichment may retrieve Confluence evidence, attach that evidence with its source, and propose links to design-basis criteria. It must not:

- recompute, overwrite, or round a kernel `value`, `status`, `canonicalUnit`, `sourceRefs`, or either fingerprint
- fill a null quantity, invent `Vi`, `Vf`, `Δt`, substrate consumed, `U`, area, `ΔTlm`, or process demand
- choose among ambiguous measurements
- set a criterion threshold, mark `approval.state` as `approved`, or change `undetermined` compatibility into `within_reference` or `outside_reference`
- present a nameplate quotient, a CV%, a tip speed, or a thermal difference as a manufacturing approval

A proposed criterion link stays a proposal until a person approves a versioned criterion that already has a threshold, comparator, direction, rationale, source, and applicability. The kernel will still report `pending_human_review`.
