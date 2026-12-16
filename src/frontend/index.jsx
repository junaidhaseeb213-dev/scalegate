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
  Text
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

function Workbench() {
  const [scenario, setScenario] = useState('A');
  const [runToken, setRunToken] = useState(0);
  const [report, setReport] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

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
  const reported = report && Array.isArray(report.reportedEvidence) ? report.reportedEvidence.length : 0;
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
        <Text>Pilot VES-PILOT-500L: 0.35 m³ working, 0.5 m³ nominal. Manufacturing target VES-MFG-10000L: 7.0 m³ working, 10.0 m³ nominal.</Text>
        <Text>{report ? report.nonAuthorityStatement : 'synthetic_demo records have no process authority.'}</Text>
      </SectionMessage>
      <Select
        options={SCENARIOS}
        value={SCENARIOS.find((item) => item.value === scenario)}
        onChange={(selected) => {
          const next = scenarioValue(selected);
          if (next) {
            setScenario(next);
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
          <Text>{`Calculated ${calculated}. Reported evidence slots ${reported}. Blocked ${blocked}.`}</Text>
          <Text>{`Design-basis compatibility: ${report.engineeringCompatibility.status}. Human review: ${report.humanReviewDisposition}.`}</Text>
          {report.evidenceCoverage.map((dimension) => (
            <Box key={dimension.dimension}>
              <Text>{`${dimension.dimension}: applicable ${dimension.applicableDenominator}, present ${dimension.counts.present_usable}, unresolved ${dimension.gaps.length}`}</Text>
              {dimension.gaps.slice(0, 6).map((gap) => (
                <Text key={`${dimension.dimension}-${gap.field}-${gap.evidenceId || gap.formulaId || 'gap'}`}>{`${gap.field}: ${gap.reason}`}</Text>
              ))}
            </Box>
          ))}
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
          <Text>{`Nameplate quotient ${report.comparisons.nameplateQuotient.value} ${report.comparisons.nameplateQuotient.unit}, basis ${report.comparisons.nameplateQuotient.basis}. Label ratio, not a criterion.`}</Text>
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
          <Code>{report.inputFingerprint}</Code>
          <Text>{`Engine version ${report.engineVersion}.`}</Text>
          {report.results.slice(0, 4).map((result) => (
            <Text key={`ref-${result.resultId}`}>{`${result.formulaId} sourceRefs ${result.sourceRefs.join(', ') || 'none'}`}</Text>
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
