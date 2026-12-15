# Engineering data dictionary (S1)

**Schema version:** `s1.0.0`  
**Data class:** `synthetic_demo`

Eleven business entities make up the model. Host and product are stored together. Evidence records are nested on measurements. Expected findings live only in the oracle file. File wrappers (`dataset_collection`, `manufacturing_target_evidence`, `scenario_evidence_slice`) and criterion or stage parts are structural. They are not extra business entities.

## Entity catalogue

### Campaign

Assessment container `PF-PROT-001`. Points at the host/product, the three vessel roles, and the design basis. Holds the assay lock and the nominal nameplate quotient. Schema: `schemas/campaign.schema.json`.

### Host/product

One document, `HP-DEMO-PF-PROT-001`, with host `HOST-DEMO-BS-001` and product `PROD-DEMO-PROT-001`. Host carries strain label `DEMO-BS-PROT-01` with `strainDesignationStatus: "synthetic_demo"` and a null genotype. Product location is `extracellular`. Schema: `schemas/host-product.schema.json`.

### Vessel

`VES-LAB-005L`, `VES-PILOT-500L`, `VES-MFG-10000L`. Each has `nominalVolumeLitres`, `assumption: true`, and measurements for nominal, total, and working volume plus declared geometry. Schema: `schemas/vessel.schema.json`.

### Batch run

`RUN-LAB-001` and `RUN-PILOT-001` through `RUN-PILOT-003`. Clock times are null. Each run owns measurements and nine `not_calculated` performance results. Schema: `schemas/batch-run.schema.json`.

### Measurement

One observed or declared slot. Required links: `campaignId`, and nullable `vesselId`, `batchRunId`, `lotId`, `scenarioId`. The numeric payload is the common envelope below. Schema: `schemas/measurement.schema.json`.

### Performance result

A derived slot that this stage does not fill. `status` is `not_calculated`, `resultValue` is null, `primaryAssayUnit` is `U/mL`, and `conversionFactor` is null. `resultUnit` is the calculation’s own unit, which is not rewritten into `U/mL`. Schema: `schemas/performance-result.schema.json`.

### Feedstock lot

`FS-LOT-DEMO-001`, `FS-LOT-DEMO-002`, `FS-LOT-DEMO-003`. Material name is “Synthetic demo carbon-source placeholder”. Each lot has a substrate mass-fraction assay and a moisture fraction. Schema: `schemas/feedstock.schema.json`.

### Downstream profile

`DSP-DEMO-PROT-001`. Three stage names and a null capacity measurement. `operatingConditions` is null on every stage. Schema: `schemas/downstream-profile.schema.json`.

### Scale-up design basis

`DB-DEMO-PF-PROT-001`. Five dimensions and eleven criteria (nine calculation criteria and two evidence watches). Thresholds are null. Schema: `schemas/design-basis.schema.json`. See [scale-up-design-basis.md](scale-up-design-basis.md).

### Evidence record

Nested on every measurement: `entity: "evidence_record"`, `subjectType: "measurement"`, `subjectId` equal to the measurement id, a statement, and a `synthetic-fixture://` source. `supportsProcessAuthority` is false. Synthetic evidence cannot authorize a process.

### Expected finding

Test-only oracle rows `ORACLE-A` through `ORACLE-D` inside `ORACLE-FILE-S1`. `testOnly` is true. Domain files do not contain these ids. Schema: `schemas/expected-findings.schema.json`.

## Common measurement envelope

Every quantity object carries:

| Field | Role |
| --- | --- |
| `value` | Finite number, or JSON null when the slot is absent |
| `valueKind` | `declared_fixture`, `recorded_observation`, `absent`, or `measured_zero` |
| `qualityStatus` | `synthetic_unvalidated`, `absent_not_zero`, or `measured_zero` |
| `unit` | As-recorded unit token |
| `canonicalUnit` | S1 storage token from the table below |
| `basis` | What the number refers to (working volume, nameplate, lot certificate, and so on) |
| `sourceRef` | `synthetic-fixture://PF-PROT-001/...` |
| `dataClass` | `synthetic_demo` |

`recorded_observation` means the slot is shaped like an observation. `qualityStatus: "synthetic_unvalidated"` means the number was written for the demo. It does not mean a laboratory measurement occurred.

## Canonical unit conventions

| `quantityKind` | `unit` | `canonicalUnit` |
| --- | --- | --- |
| `nominal_volume`, `total_volume`, `working_volume` | `m3` | `m3` |
| `impeller_diameter` | `m` | `m` |
| `rotational_speed` | `1/s` | `1/s` |
| `rotational_speed_rpm` | `1/min` | `1/min` |
| `impeller_power`, `cooling_duty` | `W` | `W` |
| `power_number`, `moisture_fraction`, `batch_variability` result | `1` | `1` |
| `fluid_density` | `kg/m3` | `kg/m3` |
| `volumetric_mass_transfer_coefficient` | `1/s` | `1/s` |
| `oxygen_transfer_rate`, `oxygen_uptake_rate` | `mol/m3/s` | `mol/m3/s` |
| `enzyme_activity` | `U/mL` | `U/mL` |
| `volumetric_productivity` result | `U/mL/h` | `U/mL/h` |
| `fermentation_yield` result | `U/g` | `U/g` |
| `substrate_mass_concentration`, `product_mass_concentration` | `g/L` | `kg/m3` |
| `substrate_mass_fraction` | `g/kg` | `g/kg` |
| `downstream_processing_capacity` | `m3/s` | `m3/s` |
| Nameplate quotient | `m3/m3` | `m3/m3` |

SI is the storage scale for mechanical, volume, and oxygen quantities. Enzyme activity stays in assay units because a unit `U` is defined by an assay, not by SI. Certificate substrate fraction stays in `g/kg`. For substrate and product mass concentration, `1 g/L = 1 kg/m3`, so a present number is already on the canonical scale. Nominal litre labels remain beside the cubic-metre measurements: `nominalVolumeLitres = nominal m3 × 1000`.

Rotational speed used by a future tip-speed or power formula is `1/s`. A value stored as `1/min` is divided by 60 first.

## Missing-data semantics

- `value: null`, `valueKind: "absent"`, `qualityStatus: "absent_not_zero"` means the slot was considered and is unknown.
- `value: 0` is allowed only with `valueKind: "measured_zero"` and `qualityStatus: "measured_zero"`. This fixture has no such row. Zero is not a synonym for missing.
- Omitting the measurement object entirely is a structural defect. Scenarios B, C, and D keep the measurement object and set the value to null so the gap is visible.
- Unknown run clocks are `startedAt: null` and `endedAt: null`.
- JSON null is the S1 semantic for absence in these files. A later Forge Key-Value mapping cannot persist JSON null and would need an explicit presence flag. That mapping is out of scope here.

Controlled vocabulary and validation rules are exercised by `npm test`. The rule catalogue is in [dataset-documentation.md](dataset-documentation.md).
