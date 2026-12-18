const hoursPerUnit = { h: 1n, d: 24n, w: 168n, y: 1n };

function duration(value) {
  if (typeof value !== 'string') return null;
  const match = /^([1-9]\d*)([hdwy])$/.exec(value);
  if (!match) return null;
  return { length: BigInt(match[1]) * hoursPerUnit[match[2]], calendar: match[2] === 'y' };
}

export function retentionTotalShorter(_model, subject) {
  const stream = subject.type === 'TelemetryStream';
  const policy = stream ? subject.data?.retention : subject.data?.telemetry_roles?.store?.retention;
  const interactive = duration(policy?.period);
  const total = duration(policy?.total_period);
  if (!interactive || !total || total.calendar !== interactive.calendar || total.length >= interactive.length) {
    return { ok: true };
  }
  const field = stream ? 'retention.total_period' : 'telemetry_roles.store.retention.total_period';
  return { ok: false, context: { field, total: policy.total_period, interactive: policy.period } };
}
