# Problem definition (S0)

**Data class:** `synthetic_demo`

Pilot-to-manufacturing reviews fail open when evidence is scattered across vessel notes, run sheets, lot certificates, and downstream comments. A nominal volume such as 500 L or 10,000 L can be treated as if it were the broth volume. An enzyme activity in `U/mL` can be treated as if it were a mass titer in `g/L`. A missing kLa, OTR, or cooling duty can disappear behind a confident summary.

ScaleGate defines the problem as an evidence-completeness problem for campaign `PF-PROT-001`. The synthetic scenario is an engineered *Bacillus subtilis* production-strain concept (`DEMO-BS-PROT-01`) producing extracellular protease by aerobic submerged fed-batch. The primary pair is the 500 L pilot fixture to the 10,000 L manufacturing fixture. The 5 L laboratory fixture is context. Those volumes and the strain label are `synthetic_demo`, not validated specifications.

The product answer is a packet a human can review: which slots are populated, which are explicit nulls, which quantities share a unit and a basis, and which scenario status applies. The packet does not decide that the process is scaled.

## Personas

| Persona | Responsibility in the demo |
| --- | --- |
| Pilot fermentation scientist | Records run evidence and protects the `U/mL` assay basis |
| Scale-up process engineer | Selects design-basis criteria and compares the pilot frame with the manufacturing target |
| MSAT reviewer | Reads scenario status and gaps before a human engineering review |

## Jobs to be done

- When I prepare a pilot-to-plant review, I want every selected criterion to show its evidence or its explicit gap, so the review starts from the record rather than from memory.
- When I see protease activity and a mass concentration, I want them stored as separate quantities, so a conversion factor cannot appear without a validated assay record.
- When the manufacturing target lacks kLa, OTR, or cooling duty, I want the scenario status to stay `INSUFFICIENT_EVIDENCE`, so a nameplate volume cannot stand in for missing transfer or heat evidence.
- When lot certificates differ and downstream capacity is blank, I want `CONDITIONAL`, so fermentation evidence is not mistaken for a full plant handoff.
- When scoped evidence is complete, I want `READY_FOR_ENGINEERING_REVIEW` to mean only that the slots are populated.

## Eight-step workflow

The working detail lives in [user-workflow.md](user-workflow.md). The steps are:

1. **Step 1.** Frame campaign `PF-PROT-001` and confirm `dataClass` is `synthetic_demo`.
2. **Step 2.** Lock host `HOST-DEMO-BS-001`, product `PROD-DEMO-PROT-001`, strain label `DEMO-BS-PROT-01`, and the `U/mL` assay basis.
3. **Step 3.** Attach `VES-LAB-005L`, `VES-PILOT-500L`, and `VES-MFG-10000L`, and record nominal litres separately from working volume.
4. **Step 4.** Attach the laboratory context run and the three comparable 500 L pilot runs.
5. **Step 5.** Attach the three feedstock lots and the downstream profile.
6. **Step 6.** Select design-basis criteria with source, rationale, unit, applicability, and approval state.
7. **Step 7.** Review the five dimensions and the scenario status: `INSUFFICIENT_EVIDENCE`, `CONDITIONAL`, or `READY_FOR_ENGINEERING_REVIEW`.
8. **Step 8.** Hand the packet to engineering review with the non-authority boundary visible.

ScaleGate evidence-completeness labels do not approve a process, set an operating limit, release a batch, or establish a validated industrial benchmark.
