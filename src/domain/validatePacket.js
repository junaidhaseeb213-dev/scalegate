// S2.0 packet validator.
// It reads an S1 packet and reports structural problems.
// It does not calculate scale-up results, fill missing inputs, or change the packet.

const SCHEMA_VERSION = '2.0.0';
const DATA_CLASS = 'synthetic_demo';

function isQuantity(value) {
  return Boolean(value)
    && typeof value === 'object'
    && Object.prototype.hasOwnProperty.call(value, 'value')
    && Object.prototype.hasOwnProperty.call(value, 'valueKind')
    && Object.prototype.hasOwnProperty.call(value, 'qualityStatus');
}

function indexById(items) {
  const index = new Map();
  for (const item of items || []) {
    if (item && typeof item.id === 'string') {
      index.set(item.id, item);
    }
  }
  return index;
}

/**
 * Validate an S1 packet. `packet` is not modified.
 * Diagnostics use { path, code, message, severity }.
 */
export function validatePacket(packet) {
  const diagnostics = [];
  const push = (path, code, message, severity = 'error') => {
    diagnostics.push({ path, code, message, severity });
  };

  if (!packet || typeof packet !== 'object' || !packet.campaign || typeof packet.campaign.id !== 'string') {
    push('$', 'INVALID_PACKET', 'An evaluation packet needs a campaign id.');
    return { schemaVersion: SCHEMA_VERSION, dataClass: DATA_CLASS, ok: false, diagnostics };
  }

  const campaignId = packet.campaign.id;
  const vessels = indexById(packet.vessels);
  const runs = indexById(packet.runs);
  const lots = indexById(packet.lots);
  const seenIds = new Map();

  const requireVessel = (id, path) => {
    if (typeof id !== 'string' || !vessels.has(id)) {
      push(path, 'BROKEN_REF', `Vessel reference ${String(id)} does not resolve in this packet.`);
    }
  };

  if (packet.campaign.primaryAssayBasis !== 'enzyme_activity' || packet.campaign.primaryAssayUnit !== 'U/mL') {
    push('$.campaign', 'ASSAY_UNIT', 'The campaign assay basis is enzyme activity in U/mL.');
  }
  if (packet.campaign.massToActivityConversionFactor !== null) {
    push('$.campaign.massToActivityConversionFactor', 'ASSAY_CONVERSION', 'The mass-to-activity conversion factor stays null.');
  }
  requireVessel(packet.campaign.contextVesselId, '$.campaign.contextVesselId');
  requireVessel(packet.campaign.sourceVesselId, '$.campaign.sourceVesselId');
  requireVessel(packet.campaign.targetVesselId, '$.campaign.targetVesselId');

  const host = packet.hostProduct && packet.hostProduct.host;
  const product = packet.hostProduct && packet.hostProduct.product;
  if (!host || host.id !== packet.campaign.hostId) {
    push('$.campaign.hostId', 'BROKEN_REF', 'Campaign hostId does not resolve to the host record.');
  }
  if (!product || product.id !== packet.campaign.productId) {
    push('$.campaign.productId', 'BROKEN_REF', 'Campaign productId does not resolve to the product record.');
  }
  if (host && packet.campaign.strainId && host.strainId !== packet.campaign.strainId) {
    push('$.campaign.strainId', 'BROKEN_REF', 'Campaign strainId does not match the host strain label.');
  }
  if (product && product.primaryAssayUnit !== 'U/mL') {
    push('$.hostProduct.product.primaryAssayUnit', 'ASSAY_UNIT', 'Product assay unit is U/mL.');
  }
  if (product && product.massToActivityConversionFactor !== null) {
    push('$.hostProduct.product.massToActivityConversionFactor', 'ASSAY_CONVERSION', 'The product conversion factor stays null.');
  }
  if (!packet.designBasis || packet.designBasis.id !== packet.campaign.designBasisId) {
    push('$.campaign.designBasisId', 'BROKEN_REF', 'Campaign designBasisId does not resolve.');
  } else {
    requireVessel(packet.designBasis.contextVesselId, '$.designBasis.contextVesselId');
    requireVessel(packet.designBasis.sourceVesselId, '$.designBasis.sourceVesselId');
    requireVessel(packet.designBasis.targetVesselId, '$.designBasis.targetVesselId');
  }
  if (packet.designBasis && typeof packet.designBasis === 'object') {
    const quotient = packet.designBasis.nominalNameplateQuotient;
    const quotientPath = '$.designBasis.nominalNameplateQuotient';
    if (!quotient || typeof quotient !== 'object' || Array.isArray(quotient)) {
      push(quotientPath, 'INVALID_NAMEPLATE_QUOTIENT', 'nominalNameplateQuotient must be an object with a finite value, unit, and basis.');
    } else {
      if (typeof quotient.value !== 'number' || !Number.isFinite(quotient.value)) {
        push(`${quotientPath}.value`, 'INVALID_NAMEPLATE_QUOTIENT', 'nominalNameplateQuotient.value must be a finite number.');
      }
      if (typeof quotient.unit !== 'string' || quotient.unit.length === 0) {
        push(`${quotientPath}.unit`, 'INVALID_NAMEPLATE_QUOTIENT', 'nominalNameplateQuotient.unit must be a non-empty string.');
      }
      if (typeof quotient.basis !== 'string' || quotient.basis.length === 0) {
        push(`${quotientPath}.basis`, 'INVALID_NAMEPLATE_QUOTIENT', 'nominalNameplateQuotient.basis must be a non-empty string.');
      }
    }
  }
  if (packet.manufacturingTarget) {
    requireVessel(packet.manufacturingTarget.vesselId, '$.manufacturingTarget.vesselId');
  }
  if (packet.downstream && product && packet.downstream.productId !== product.id) {
    push('$.downstream.productId', 'BROKEN_REF', 'Downstream productId does not resolve to the campaign product.');
  }

  // Both volume slots must be finite numbers before the inequality is checked.
  // A null slot is absence, not a volume of zero, so it is not compared.
  for (const vessel of packet.vessels || []) {
    const measurements = vessel.measurements || [];
    const total = measurements.filter((item) => item.quantityKind === 'total_volume');
    const working = measurements.filter((item) => item.quantityKind === 'working_volume');
    if (total.length === 1 && working.length === 1) {
      const totalValue = total[0].quantity && total[0].quantity.value;
      const workingValue = working[0].quantity && working[0].quantity.value;
      if (
        typeof totalValue === 'number'
        && typeof workingValue === 'number'
        && Number.isFinite(totalValue)
        && Number.isFinite(workingValue)
        && workingValue > totalValue
      ) {
        push(
          `$.vessels.${vessel.id}`,
          'WORKING_VOLUME_EXCEEDS_TOTAL',
          'Working volume is greater than total volume.'
        );
      }
    }
  }

  function checkQuantity(quantity, path) {
    const { value, valueKind, qualityStatus } = quantity;
    if (value === null || valueKind === 'absent') {
      if (value !== null || valueKind !== 'absent' || qualityStatus !== 'absent_not_zero') {
        push(path, 'ABSENT_MISMATCH', 'An unknown quantity uses null, valueKind absent, and qualityStatus absent_not_zero.');
      }
      return;
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      push(path, 'NON_FINITE', 'A quantity value is a finite number or an explicit null.');
      return;
    }
    if (value === 0) {
      if (valueKind !== 'measured_zero' || qualityStatus !== 'measured_zero') {
        push(path, 'ZERO_WITHOUT_MEASURED_ZERO', 'Numeric zero is legal only when valueKind and qualityStatus are both measured_zero.');
      }
      return;
    }
    if (valueKind === 'measured_zero' || qualityStatus === 'measured_zero') {
      push(path, 'MEASURED_ZERO_MISMATCH', 'measured_zero applies only when the value is 0 and both status fields agree.');
      return;
    }
    if (value < 0) {
      push(path, 'NEGATIVE_MAGNITUDE', 'This quantity is non-signed, so a negative magnitude is invalid.');
    }
  }

  function walk(value, path) {
    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, `${path}[${index}]`));
      return;
    }
    if (!value || typeof value !== 'object') {
      return;
    }

    if (typeof value.id === 'string') {
      if (seenIds.has(value.id)) {
        push(path, 'DUPLICATE_ID', `Id ${value.id} is also used at ${seenIds.get(value.id)}.`);
      } else {
        seenIds.set(value.id, path);
      }
    }
    if (typeof value.campaignId === 'string' && value.campaignId !== campaignId) {
      push(`${path}.campaignId`, 'CROSS_CAMPAIGN_REF', `campaignId ${value.campaignId} does not match ${campaignId}.`);
    }
    if (isQuantity(value)) {
      checkQuantity(value, path);
    }
    if (Object.prototype.hasOwnProperty.call(value, 'conversionFactor') && value.conversionFactor !== null) {
      push(`${path}.conversionFactor`, 'ASSAY_CONVERSION', 'conversionFactor stays null. U/mL is not converted to g/L.');
    }
    if (
      Object.prototype.hasOwnProperty.call(value, 'massToActivityConversionFactor')
      && value.massToActivityConversionFactor !== null
    ) {
      push(`${path}.massToActivityConversionFactor`, 'ASSAY_CONVERSION', 'massToActivityConversionFactor stays null.');
    }
    if (value.entity === 'batch_run') {
      if (typeof value.vesselId !== 'string' || !vessels.has(value.vesselId)) {
        push(`${path}.vesselId`, 'BROKEN_REF', `Run ${value.id || path} references an unknown vessel.`);
      }
      if (typeof value.feedstockLotId !== 'string' || !lots.has(value.feedstockLotId)) {
        push(`${path}.feedstockLotId`, 'BROKEN_REF', `Run ${value.id || path} references an unknown feedstock lot.`);
      }
    }
    if (value.entity === 'measurement') {
      if (typeof value.vesselId === 'string' && !vessels.has(value.vesselId)) {
        push(`${path}.vesselId`, 'BROKEN_REF', `Measurement ${value.id || path} references an unknown vessel.`);
      }
      if (typeof value.batchRunId === 'string' && !runs.has(value.batchRunId)) {
        push(`${path}.batchRunId`, 'BROKEN_REF', `Measurement ${value.id || path} references an unknown run.`);
      }
      if (typeof value.lotId === 'string' && !lots.has(value.lotId)) {
        push(`${path}.lotId`, 'BROKEN_REF', `Measurement ${value.id || path} references an unknown feedstock lot.`);
      }
      if (!value.evidence || value.evidence.subjectId !== value.id) {
        push(`${path}.evidence.subjectId`, 'BROKEN_REF', 'Evidence subjectId must equal the measurement id.');
      }
      if (value.quantityKind === 'enzyme_activity' && value.quantity && value.quantity.unit !== 'U/mL') {
        push(`${path}.quantity.unit`, 'ASSAY_UNIT', 'Enzyme activity is recorded in U/mL.');
      }
    }
    if (value.entity === 'performance_result') {
      if (value.primaryAssayUnit !== 'U/mL') {
        push(`${path}.primaryAssayUnit`, 'ASSAY_UNIT', 'Performance results keep the U/mL assay lock.');
      }
    }

    for (const [key, child] of Object.entries(value)) {
      if (child && typeof child === 'object') {
        walk(child, `${path}.${key}`);
      }
    }
  }

  walk(packet, '$');

  return {
    schemaVersion: SCHEMA_VERSION,
    dataClass: DATA_CLASS,
    ok: diagnostics.every((item) => item.severity !== 'error'),
    diagnostics
  };
}
