# Process model (S1)

**Data class:** `synthetic_demo`  
**Culture class:** aerobic submerged fed-batch  
**Product location:** extracellular protease

This model names lifecycle stages and the pilot-to-manufacturing evidence layers. It does not set temperatures, feed rates, media compositions, or genetic designs. Stage operating conditions in the downstream profile are null.

## Lifecycle stages

| Stage | What the fixture is allowed to carry |
| --- | --- |
| 1. Assessment framing | Campaign `PF-PROT-001`, host/product, assay lock `U/mL`, design basis |
| 2. Lot identity | Three synthetic feedstock certificates. Material name is a placeholder, not a recipe |
| 3. Vessel preparation | Nominal label, total volume, working volume, declared geometry and power slots |
| 4. Inoculation | Named only. No inoculum mass, age, or procedure is stored |
| 5. Initial batch growth | Named only. No growth-rate claim is stored |
| 6. Fed-batch production | Endpoint activity, OUR stand-in, and residual substrate on a run. No feed profile |
| 7. Broth harvest | Named only. The activity basis is broth supernatant endpoint `U/mL` |
| 8. Downstream handoff | Stage names: solid-liquid separation, concentration, formulation. Capacity may be null |
| 9. Evidence closeout | Scenario status for engineering review. Calculations remain `not_calculated` |

Fed-batch matters for later math: broth volume changes, so an endpoint concentration times a nameplate volume is not a formed-product total. The S1 fixture stores concentrations and leaves yield `not_calculated`.

## Scale-transition layer map

Primary pair: `VES-PILOT-500L` (500 L nominal label, 0.5 m³ declared total, 0.35 m³ working) → `VES-MFG-10000L` (10,000 L nominal label, 10 m³ declared total, 7 m³ working).

Context only: `VES-LAB-005L` (5 L nominal label, 0.005 m³ declared total, 0.003 m³ working).

The nominal quotient 10 / 0.5 = 20 m³/m³ is a label layer. It is not one of the evidence layers below.

| Layer | Pilot source in this fixture | Manufacturing target in this fixture |
| --- | --- | --- |
| Nameplate label | 500 L, `synthetic_demo` | 10,000 L, `synthetic_demo` |
| Working and total volume | Finite m³ values, working ≤ total | Finite m³ values, working ≤ total |
| Mixing inputs | Declared diameter, rps, rpm, ungassed power. Power number and density null | Same pattern. Speeds are independent fixture constants, not a scale-down rule |
| Oxygen evidence | Declared kLa and OTR on the vessel. OUR on each pilot run | Slice A finite. Slice B sets kLa and OTR to null and keeps OUR and cooling duty |
| Heat evidence | Declared cooling duty | Slice A and B finite. Slice C sets cooling duty to null |
| Activity evidence | Three comparable runs, endpoint `U/mL` | No manufacturing batch runs |
| Materials | Shared lot on the comparable runs. Two further lots exist for certificate spread | Not a target-vessel property |
| Downstream | Profile `DSP-DEMO-PROT-001`, capacity null | Same profile. Scenario D owns this gap |

Laboratory oxygen, heat, and activity values exist so the context fixture is well formed. They are not the primary comparison pair.

## What a reviewer can conclude

A reviewer can see which layer has a finite `synthetic_demo` slot and which layer is an explicit null. A reviewer cannot conclude that the manufacturing fixture matches the pilot on P/V, tip speed, oxygen transfer, heat removal, productivity, or yield. Those results are not calculated in this stage, and no universal limit is declared.
