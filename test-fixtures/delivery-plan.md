# Module Plan

Archetype: Headless Tool

## Architecture & Capability Map

```mermaid
flowchart LR
  Owner --> Tool --> Data[(Private state)]
```

## Self-Audit

- Day-1: Inspect the first saved value.
- Day-7: Inspect the same value after upgrading.
- Anti-Bloat: Exclude remote services.

## Outcomes Checklist

- [x] Read the exact stored value.

## Verification

The fixture reads a seeded value over the public tool route.
