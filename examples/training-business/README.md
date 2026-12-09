# Example - Training Business (v2.8)

A complete v2.8 blueprint of a fictional business that runs paid online and in-person workshops, records a video course, and sells subscription access to it.

This model is the primary v2.8 quick-start example: it connects organization goals, capabilities, business processes, user stories, domain concepts, operations, rules, and test cases in one slice (`training/`) that passes validation, semantic checks, and quality checks cleanly.

## Layout

```text
.blueprint/v2.8/
  blueprint.yaml          root metadata and slice declaration
  training/               arch, capabilities, concepts, domain, goals,
                          governance, interactions, models, rules, story, tests
```

## Validate and inspect

From the repository root (after `npm install` and `npm run build`):

```bash
npm run validate -- examples/training-business/.blueprint/v2.8 --schemas schema
npm run check -- examples/training-business/.blueprint/v2.8
npm run quality -- examples/training-business/.blueprint/v2.8
```

## What it demonstrates

- **Organization-level v2.8 modeling** with goals, capabilities, value streams, processes, and stories linked to domain rules and tests.
- **Clean baseline** that passes all three local gates without errors.
- **Self-contained fictional domain** suitable for trying out edits and agent commands.

See also: [All examples](../README.md) · [Model setup guide](../../docs/2026-11-25-model-setup.md) · [Schema Reference](../../docs/schema-reference.md).
