import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Code,
  DynamicTable,
  Heading,
  Lozenge,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
  Toggle
} from '@forge/react';
import { invoke } from '@forge/bridge';

const SCENARIOS = [
  { label: 'Scenario A', value: 'A' },
  { label: 'Scenario B', value: 'B' },
  { label: 'Scenario C', value: 'C' },
  { label: 'Scenario D', value: 'D' }
];

function scenarioValue(selected) {
  if (selected && typeof selected.value === 'string') {
    return selected.value;
  }
  return typeof selected === 'string' ? selected : null;
}

function appearanceFor(status) {
  if (status === 'calculated' || status === 'calculated_with_assumptions') {
    return 'information';
  }
  if (status === 'missing_inputs' || status === 'incompatible_basis' || status === 'invalid_inputs') {
    return 'warning';
  }
  return 'default';
}

function formatValue(result) {
  if (result.value === null || result.value === undefined) {
    return 'value: null';
  }
  return `${result.value} ${result.canonicalUnit || ''}`.trim();
}

function sideText(side) {
  if (!side || side.value === null || side.value === undefined) {
    return 'absent';
  }
  return `${side.value} ${side.unit || ''}`.trim();
}

function familyOf(formulaId) {
  if (formulaId === 'specific_power_input' || formulaId === 'impeller_tip_speed') {
    return 'mechanical';
  }
  if (
    formulaId === 'volumetric_mass_transfer_coefficient'
    || formulaId === 'oxygen_transfer_rate'
    || formulaId === 'oxygen_uptake_rate'
    || formulaId === 'dissolved_oxygen_balance'
  ) {
    return 'oxygen';
  }
  if (
    formulaId === 'volumetric_productivity'
    || formulaId === 'fermentation_yield'
    || formulaId === 'batch_variability'
  ) {
    return 'biological';
  }
  if (formulaId === 'heat_removal_comparison') {
    return 'thermal';
  }
  return 'other';
}

function scaleSentence(report) {
  const working = report && report.comparisons && report.comparisons.workingVolume;
  const nominal = report && report.comparisons && report.comparisons.nominalVolume;
  if (!working || !nominal) {
    return 'Working and nominal volumes are read from the report after evaluation.';
  }
  return `Source working ${sideText(working.source)}, nominal ${sideText(nominal.source)}. Target working ${sideText(working.target)}, nominal ${sideText(nominal.target)}.`;
}

function Workbench() {
  const [scenario, setScenario] = useState('A');
  const [runToken, setRunToken] = useState(0);
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showAllGaps, setShowAllGaps] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    invoke('evaluateScaleGatePacket', { scenarioId: scenario })
      .then((next) => {
        if (active) {
          setReport(next);
          setLoading(false);
        }
      })
      .catch((cause) => {
        if (active) {
          setError(cause && cause.message ? cause.message : 'The evaluation request failed.');
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [scenario, runToken]);

  const calculated = report ? report.results.filter((item) => item.status === 'calculated' || item.status === 'calculated_with_assumptions').length : 0;
  const blocked = report ? report.results.filter((item) => item.status === 'missing_inputs' || item.status === 'incompatible_basis' || item.status === 'invalid_inputs').length : 0;
  const notApplicable = report ? report.results.filter((item) => item.status === 'not_applicable').length : 0;
  const total = report ? report.results.length : 0;
  const reported = report && Array.isArray(report.reportedEvidence) ? report.reportedEvidence.length : 0;
  const nameplate = report && report.comparisons ? report.comparisons.nameplateQuotient : null;
  const comparisonRows = report && report.comparisons ? ['workingVolume', 'nominalVolume', 'impellerPower', 'specificPower', 'tipSpeed'].map((key) => {
    const row = report.comparisons[key] || {};
    return {
      key,
      cells: [
        { key: 'metric', content: key },
        { key: 'delta', content: row.delta === null || row.delta === undefined ? '—' : String(row.delta) },
        { key: 'ratio', content: row.ratio === null || row.ratio === undefined ? row.ratioStatus || '—' : String(row.ratio) },
        { key: 'relative', content: row.relativeChangePct === null || row.relativeChangePct === undefined ? '—' : String(row.relativeChangePct) },
        { key: 'status', content: row.status || '—' }
      ]
    };
  }) : [];

  return (
    <Stack space="space.200">
      <Heading as="h1">ScaleGate engineering evidence</Heading>
      <SectionMessage appearance="warning" title="synthetic_demo">
        <Text>{scaleSentence(report)}</Text>
        <Text>{report ? report.nonAuthorityStatement : 'synthetic_demo records have no process authority.'}</Text>
      </SectionMessage>
      <Select
        options={SCENARIOS}
        value={SCENARIOS.find((item) => item.value === scenario)}
        onChange={(selected) => {
          const next = scenarioValue(selected);
          if (next) {
            setScenario(next);
            setShowAllGaps(false);
          }
        }}
      />
      <Button appearance="primary" isDisabled={loading} onClick={() => setRunToken((token) => token + 1)}>
        Run scenario
      </Button>
      {loading ? <Spinner size="medium" /> : null}
      {error ? (
        <SectionMessage appearance="error" title="Evaluation failed">
          <Text>{error}</Text>
        </SectionMessage>
      ) : null}
      {report && !loading ? (
        <Stack space="space.200">
          <Heading as="h2">Evidence overview</Heading>
          <Text>{`Calculated ${calculated}. Blocked ${blocked}. Not applicable ${notApplicable}. Total ${total}.`}</Text>
          <Text>{`Reported evidence slots ${reported}.`}</Text>
          <Text>{`Design-basis compatibility: ${report.engineeringCompatibility.status}. Human review: ${report.humanReviewDisposition}.`}</Text>
          {report.evidenceCoverage.some((dimension) => dimension.gaps.length > 6) ? (
            <Toggle
              label={showAllGaps ? 'Showing every gap' : 'Show all gaps'}
              isChecked={showAllGaps}
              onChange={() => setShowAllGaps((current) => !current)}
            />
          ) : null}
          {report.evidenceCoverage.map((dimension) => {
            const visibleGaps = showAllGaps ? dimension.gaps : dimension.gaps.slice(0, 6);
            return (
              <Box key={dimension.dimension}>
                <Text>{`${dimension.dimension}: applicable ${dimension.applicableDenominator}, present ${dimension.counts.present_usable}, unresolved ${dimension.gaps.length}. Showing ${visibleGaps.length} of ${dimension.gaps.length}.`}</Text>
                {visibleGaps.map((gap, index) => (
                  <Text key={`${dimension.dimension}-${gap.field}-${gap.evidenceId || gap.formulaId || 'gap'}-${index}`}>{`${gap.field}: ${gap.reason}`}</Text>
                ))}
              </Box>
            );
          })}
          <Heading as="h2">Metric evidence</Heading>
          {report.results.map((result) => (
            <Box key={result.resultId}>
              <Stack space="space.050">
                <Lozenge appearance={appearanceFor(result.status)}>{result.status}</Lozenge>
                <Text>{`${result.formulaId} · ${result.contextId}`}</Text>
                <Text>{formatValue(result)}</Text>
                <Text>{`Formula version ${result.formulaVersion}. Diagnostics ${result.diagnosticCodes.join(', ') || 'none'}.`}</Text>
              </Stack>
            </Box>
          ))}
          <Heading as="h2">Reported evidence slots</Heading>
          {report.reportedEvidence.filter((item) => ['volumetric_mass_transfer_coefficient', 'oxygen_transfer_rate', 'oxygen_uptake_rate', 'cooling_duty', 'enzyme_activity'].includes(item.field)).map((item) => (
            <Text key={`${item.contextId}-${item.field}-${item.sourceRef}`}>{`${item.contextId} ${item.field}: ${item.value === null ? 'null' : item.value} ${item.unit || ''} (${item.role})`}</Text>
          ))}
          <Heading as="h2">Cross-scale comparison</Heading>
          <Text>{nameplate && nameplate.value !== null ? `Nameplate quotient ${nameplate.value} ${nameplate.unit || ''}, basis ${nameplate.basis}. Label ratio, not a criterion.` : 'Nameplate quotient is absent. It is a label ratio, not a criterion.'}</Text>
          <DynamicTable
            head={{
              cells: [
                { key: 'metric', content: 'Metric' },
                { key: 'delta', content: 'Delta' },
                { key: 'ratio', content: 'Ratio' },
                { key: 'relative', content: 'Relative change %' },
                { key: 'status', content: 'Status' }
              ]
            }}
            rows={comparisonRows}
          />
          <Heading as="h2">Evidence and fingerprint</Heading>
          <Text>Report SHA-256</Text>
          <Code>{report.inputFingerprint}</Code>
          <Text>{`Engine version ${report.engineVersion}.`}</Text>
          {report.results.map((result) => (
            <Box key={`ref-${result.resultId}`}>
              <Text>{`${familyOf(result.formulaId)} · ${result.formulaId} · ${result.contextId}`}</Text>
              <Text>Result SHA-256</Text>
              <Code>{result.inputFingerprint}</Code>
              <Text>{`sourceRefs ${result.sourceRefs.join(', ') || 'none'}`}</Text>
            </Box>
          ))}
          {report.diagnostics.length > 0 ? report.diagnostics.map((item) => (
            <Text key={`${item.path}-${item.code}`}>{`${item.severity} ${item.code}: ${item.message}`}</Text>
          )) : <Text>No packet diagnostics.</Text>}
        </Stack>
      ) : null}
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <Workbench />
  </React.StrictMode>
);
