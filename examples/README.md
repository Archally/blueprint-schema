# Blueprint Examples

Each directory holds a working Blueprint model you can validate and inspect locally from the repository root.

| Example | Schema | What it shows | Quick check |
| --- | --- | --- | --- |
| [Training business](training-business/) | v2.8 | Complete organization model for a fictional workshops and video-course business. Good starting point for v2.8 authoring. | `npm run validate -- examples/training-business/.blueprint/v2.8 --schemas schema` |
| [E-commerce](ecommerce/) | v2.6 & v2.8 | Minimal Viable Blueprint (v2.6, 3 contexts, ~23 entities) alongside a full v2.8 teaching model with migrations. | `npm run validate:examples` and `npm run validate:ecommerce:v28` |
| [dotnet/eShop](eshop/) | v2.8 | Brownfield order-flow slice across four bounded contexts with `code_refs` pointing to the upstream codebase. | `npm run validate:eshop:v28` |
| [PrestaShop](prestashop/) | v2.8 | Large multi-context brownfield blueprint of PrestaShop v9 showing how slices scale to thousands of entities. | `npm run validate -- examples/prestashop/.blueprint/v2.8 --schemas schema/v2.8` |
| [Deployment scopes](deployment-scopes/) | v2.7 | Focused infrastructure example contrasting management grouping (`scope_ref`) with runtime placement (`hosted_on`). | `npm run validate -- examples/deployment-scopes/.blueprint/v2.7 --schemas schema/v2.7` |

See the [root README](../README.md) for installation and tool setup, and the [e-commerce example guide](../docs/2026-11-12-ecommerce-and-eshop-examples.md) for a walkthrough of the shop models.
