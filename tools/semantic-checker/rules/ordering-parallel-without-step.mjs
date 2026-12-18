export function orderingParallelWithoutStep(_model, subject) {
  const { _dynamics_family: family, parallel, step } = subject.data ?? {};
  return { ok: family !== 'ordering' || typeof parallel !== 'boolean' || Number.isInteger(step) };
}
