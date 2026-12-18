// GENERATED - do not edit.
// Emitted by tsc from the model builder's src/extraction/entities/decisionMigrationDeclarations.ts.
// That TypeScript module is the single implementation: the model builder imports it, and this
// plain-ESM copy is what the zero-build validator runs, so the two cannot disagree. Editing this
// file makes them disagree; change the TypeScript module and regenerate this copy.

function declarationOf(value, location) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return [];
    const item = value;
    if (item.id == null)
        return [];
    return [{ id: String(item.id), item, location }];
}
/** The authored ID is the display ID exposed by node lookup. */
export function decisionDeclarations(data) {
    if (!Array.isArray(data.decisions))
        return [];
    return data.decisions.flatMap((item, index) => declarationOf(item, `decisions.[${index}]`));
}
/** Both migration document types use these declarations. Change payloads declare no nodes. */
export function migrationDeclarations(data) {
    const register = Array.isArray(data.migrations)
        ? data.migrations.flatMap((item, index) => declarationOf(item, `migrations.[${index}]`))
        : [];
    return [
        ...register.map((entry) => ({ ...entry, genre: 'register' })),
        ...declarationOf(data.migration, 'migration').map((entry) => ({ ...entry, genre: 'change-program' })),
    ];
}
