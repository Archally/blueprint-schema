# Example - Deployment Scopes (v2.7)

A minimal infrastructure example for Blueprint Schema **v2.7** showing how `DeploymentScope` (`DSC###`) models management and billing partitions separately from physical or platform hosting.

## What it demonstrates

- **Orthogonal edges**: `scope_ref` names which management partition (subscription, resource group, account, project, or namespace) owns and bills a resource, while `hosted_on` names what the resource runs on.
- **Realistic split**: in [`.blueprint/v2.7/infrastructure.yaml`](./.blueprint/v2.7/infrastructure.yaml), the `Accounting DB` (`acct.IR004`) is managed under the `Accounting` resource group (`acct.DSC003`) while running on the `Shared SQL elastic pool` (`shared.IR002`), which belongs to `Shared Platform` (`shared.DSC002`).
- **Nested scope tree**: top-tier subscription `ops.DSC001` with child resource groups linked via `parent`.

## Layout

```text
.blueprint/v2.7/
  infrastructure.yaml     deployment scopes and managed database resources
```

## Validate

From the repository root:

```bash
npm run validate -- examples/deployment-scopes/.blueprint/v2.7 --schemas schema/v2.7
```

See also: [All examples](../README.md) · [Schema Reference](../../docs/schema-reference.md).
