export function bindingAmbiguousWinner(_model, subject) {
  const ambiguities = subject.data?._bindingAmbiguities;
  if (!Array.isArray(ambiguities) || ambiguities.length === 0) return { ok: true };

  return {
    ok: false,
    context: {
      conflicts: ambiguities
        .map(({ need, environment, bindings, differences }) =>
          `need "${need}" in "${environment}": ${bindings.join(', ')} differ in ${differences.join(', ')}`)
        .join('. '),
    },
  };
}
