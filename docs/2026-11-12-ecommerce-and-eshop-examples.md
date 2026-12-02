# Ecommerce and eShop examples

The public repository carries two independent ecommerce versions and a compact eShop model.
Run these commands from the root of a Blueprint Schema checkout with dependencies installed.

| Example | Model directory | Validation command |
|---|---|---|
| Legacy ecommerce v2.6 | `examples/ecommerce/.blueprint/v2.6` | `node tools/validator/src/cli.mjs examples/ecommerce/.blueprint/v2.6 --schemas schema/v2.6` |
| Ecommerce v2.8 | `examples/ecommerce/.blueprint/v2.8` | `node tools/validator/src/cli.mjs examples/ecommerce/.blueprint/v2.8 --schemas schema/v2.8` |
| eShop v2.8 | `examples/eshop/.blueprint/v2.8` | `node tools/validator/src/cli.mjs examples/eshop/.blueprint/v2.8 --schemas schema/v2.8` |

The legacy v2.6 teaching model has its own history, generated views and commands.
Its `validate:examples`, `check:examples` and `render:ecommerce` entry points retain their existing
v2.6 behavior. The v2.8 directories are separate models with their own validation commands.

Ecommerce v2.8 contains the complete model and nine migration files. MIG004 (Add loyalty program)
is an intentional invalid migration that demonstrates a replay reporting an error. A full TO-BE
replay stops there; the migration sequence is not advertised as a successful end-to-end replay.
Model conformance validation and migration replay answer different questions. eShop is the smaller
example with catalog, basket, ordering and payment contexts. Each model's own README describes it.

Generated `.specs/` views and editor settings are not part of the published models.

## Author a telemetry hop in ecommerce v2.8

In `telemetry.infrastructure.yaml`, the InventoryService log push to OpenTelemetry Gateway
(`TFL001`) selects the E-Shop Structured Log v1.0 convention (`LGC001`) and runs in staging
(`ENV002`). These are the fields that describe the route and select the record.

```yaml
telemetry:
  flows:
    - id: TFL001                       # InventoryService log push to OpenTelemetry Gateway
      signal: logs
      source: SVC004                   # InventoryService
      target: IR017                    # OpenTelemetry Gateway
      environment_refs:
        - ENV002                       # staging
      acquisition: push
      protocol: OTLP/gRPC
      encoding: protobuf
      convention_ref: LGC001           # E-Shop Structured Log v1.0
```

To model an explicitly unknown retention period, see the Azure Log Analytics Workspace
(`IR023`), whose store retention has `basis: unknown`. Its Inventory application trace logs
stream (`TSM004`) declares billable ingest in `GB/day` with `basis: unknown` and leaves the
value unset. The map labels both values unknown.

To trace a hop to Quality, open the Prometheus scrape of OpenTelemetry Gateway (`TFL007`) and
expand **Quality links**. Its `carries` list includes Storefront interaction latency
(`storefront.MT002`). The SLO Storefront interactions answer within one second
(`storefront.SLO002`) and the fitness function Storefront interactions stay within their
one-second budget (`storefront.FF002`) both reference this metric.
