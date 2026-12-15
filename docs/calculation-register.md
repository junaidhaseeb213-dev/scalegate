# Calculation register (S1 contract for a later S2 engine)

**Data class:** `synthetic_demo`  
**Execution in this repository:** none. Every performance result is `not_calculated`.

These nine candidates are the only formulas this product charter reserves. Each one returns `not_calculated` when a required input is absent, non-finite, or on an incompatible unit or basis. The engine must not substitute the nameplate volume, a literature coefficient, or zero. This document does not assign acceptance limits.

Provenance rule for a future executed result: write a new performance result with `calculationId`, `formulaVersion`, the input measurement ids, the result unit, and `dataClass`. Do not overwrite an earlier result. In this fixture the provenance stub is `formulaVersion: "s2-not-executed"`, `reasonCode: "engine_out_of_scope"`, `inputMeasurementIds: []`, and `resultValue: null`. Evidence gaps (Scenarios B, C, and D) are recorded on the measurements and in the test oracle. They are not disguised as calculated zeros.

Data-quality checks shared by all nine:

- Inputs are finite when present.
- `unit` and `canonicalUnit` match the dictionary.
- The volume basis is named. Working volume is the liquid volume for specific power and volumetric rates. Nominal litres are not that volume.
- `dataClass` is `synthetic_demo` for this fixture.
- `primaryAssayUnit` on the result remains `U/mL` even when `resultUnit` is `W/m3` or another physical unit.
- `conversionFactor` remains null. Activity is not converted to `g/L`.

## specific_power_input

- **Formula:** `P/V = P / V`. Estimated ungassed power, only as a separate path: `P = Np · ρ · N³ · D⁵` with `N` in `1/s`, `D` in m, `ρ` in `kg/m3`, `P` in W, and `V` in m³.
- **Required inputs:** measured or declared ungassed power and working liquid volume. The estimate path also needs power number, density, rotational speed, and impeller diameter.
- **Canonical unit:** `W/m3`.
- **Quality checks:** gassed power is a different input. Do not apply the ungassed estimate to a gassed broth unless a gassed-power factor is itself an input.
- **`not_calculated` path:** power or volume absent; or the estimate path is selected and `Np`, density, `N`, or `D` is absent. This fixture leaves power number and density null, and it does not execute the direct quotient either.

## impeller_tip_speed

- **Formula:** `v_tip = π · N · D` for one identified impeller.
- **Required inputs:** rotational speed and that impeller’s diameter.
- **Canonical unit:** `m/s`, with `N` in `1/s` and `D` in m. A speed stored as `1/min` is divided by 60 before the multiply.
- **Quality checks:** report one result per impeller. Do not average impellers.
- **`not_calculated` path:** `N` or `D` absent, or the impeller identity is missing.

## volumetric_mass_transfer_coefficient

- **Formula:** none adopted. A correlation would be a named formula id plus that correlation’s own inputs and a stated validity range. No correlation id exists in this contract.
- **Required inputs:** a declared or recorded kLa, if the reviewer is comparing evidence rather than calculating it.
- **Canonical unit:** `1/s`.
- **Quality checks:** a stored kLa is evidence. It is not proof that an OTR formula was inverted.
- **`not_calculated` path:** always, until a correlation id and its inputs are all present. Scenario B additionally has a null target kLa evidence slot.

## oxygen_transfer_rate

- **Formula:** `OTR = kLa · (C* − C_L)`. `C*` needs temperature, pressure, oxygen mole fraction, and a named solubility model. An off-gas alternative uses inlet oxygen, outlet oxygen, gas flow at a stated temperature and pressure, and liquid volume.
- **Required inputs:** the inputs of the one formula path that was selected.
- **Canonical unit:** `mol/m3/s`.
- **Quality checks:** OTR and OUR stay different results. A declared OTR measurement is evidence, not this formula’s output.
- **`not_calculated` path:** any selected-path input is absent. Scenario B’s target OTR evidence is null, which is an evidence gap even before the formula runs.

## oxygen_uptake_rate

- **Formula:** off-gas oxygen balance `(F_in · C_in − F_out · C_out) / V` with consistent flow and concentration units. A biomass-yield assumption is a different formula and must be labelled as an assumption.
- **Required inputs:** the balance terms and the liquid volume, or the explicit assumption inputs.
- **Canonical unit:** `mol/m3/s` for volumetric OUR. Biomass-specific OUR is a different quantity kind and needs a stated biomass basis.
- **Quality checks:** the fixture basis `offgas_standin` means the stored OUR was not reduced from a complete off-gas balance.
- **`not_calculated` path:** balance inputs absent. Stored OUR evidence does not flip this status by itself.

## volumetric_productivity

- **Formula:** activity formed / (volume × time) over a declared process-time window.
- **Required inputs:** an activity balance, the volume basis, and the time window. In fed-batch the activity formed is a balance over changing broth volume.
- **Canonical unit:** `U/mL/h` when the assay is `U/mL` and time is in hours.
- **Quality checks:** do not multiply an endpoint `U/mL` by the nominal litre label and call it productivity. Do not emit `g/L/h` by converting `U/mL`.
- **`not_calculated` path:** the balance, volume basis, or time window is absent. This fixture has endpoint activities and null clocks, so the time window is absent.

## fermentation_yield

- **Formula:** `Y = activity formed / substrate consumed`, as totals.
- **Required inputs:** activity total, substrate total, and the feedstock assay, moisture, and purity needed to turn feed mass into substrate mass.
- **Canonical unit:** `U/g` (activity per gram of substrate).
- **Quality checks:** endpoint concentrations are not this yield when volume changes or feed is added. `U/g` here is not a specific activity that converts protease `g/L` into `U/mL`.
- **`not_calculated` path:** totals or lot-certificate inputs for the balance are incomplete.

## batch_variability

- **Formula:** for a declared population and statistic, coefficient of variation = standard deviation / mean. Standard deviation and range are alternate statistics and must be named.
- **Required inputs:** the population (which runs, which quantity, which time point) and at least the values in that population. This demo’s future population is the three pilot endpoint activities in `U/mL`.
- **Canonical unit:** `1` for a coefficient of variation.
- **Quality checks:** process spread and assay spread stay separate. No minimum count and no limit are set. Three runs do not define a statistical standard.
- **`not_calculated` path:** the population has a single run, the quantity units differ, or, as in this fixture, the engine is out of scope even though three finite `U/mL` values exist.

## heat_removal_comparison

- **Formula:** compare heat generation and heat removal in watts. Generation may include mechanical power, metabolic heat (`OUR` × a supplied heat-per-oxygen coefficient), and feed enthalpy, each only when that term is present. Removal is a stated duty, or a heat-transfer coefficient, an area, and a defined temperature difference.
- **Required inputs:** one generation side and one removal side on the same power unit.
- **Canonical unit:** `W`.
- **Quality checks:** do not insert a literature heat-per-oxygen coefficient. The coefficient is an input with provenance or the metabolic term is absent. Compare each vessel’s own result. Do not apply a universal W/m³ limit.
- **`not_calculated` path:** either side is absent. Scenario C’s target cooling duty is null. Scenario A stores a duty and still leaves the comparison `not_calculated` because generation was not assembled and the engine is out of scope.
