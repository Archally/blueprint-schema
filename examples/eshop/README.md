# Example - dotnet/eShop Order Flow (v2.8)

A brownfield blueprint slice of [dotnet/eShop](https://github.com/dotnet/eShop) modeling one end-to-end order journey: placing an order, waiting out the grace period, confirming catalog stock, taking payment, and shipping or cancelling.

The full slice notes live in [`.blueprint/v2.8/README.md`](./.blueprint/v2.8/README.md).

## Layout

```text
.blueprint/v2.8/
  blueprint.yaml          model root, upstream repository reference, and 4 slices
  eshop.arch.yaml         system, bounded contexts, services, contracts, event bus
  infrastructure.yaml     message broker topology
  ordering/               order lifecycle concepts, operations, and buyer story
  catalog/  payment/  basket/   participating context operations
```

## Validate and inspect

From the repository root (after `npm install` and `npm run build`):

```bash
npm run validate:eshop:v28
npm run check:eshop:v28
```

## What it demonstrates

- **Focused brownfield slice**: captures one critical cross-context flow without modeling unrelated admin or UI subsystems.
- **Traceable `code_refs`**: links architectural entities to source paths in `dotnet/eShop` without copying source code.
- **Event-driven context choreography** across four bounded contexts over a shared message broker.

## Attribution

dotnet/eShop is licensed under the MIT licence, (c) .NET Foundation and Contributors. This model is not affiliated with or endorsed by Microsoft or the .NET Foundation.

See also: [All examples](../README.md) · [E-commerce & eShop guide](../../docs/2026-11-12-ecommerce-and-eshop-examples.md) · [Slice README](./.blueprint/v2.8/README.md).
