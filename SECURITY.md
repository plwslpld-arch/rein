# Security Policy

## Reporting a vulnerability

Please report suspected vulnerabilities privately via GitHub Security Advisories
("Report a vulnerability" on the repo's Security tab) rather than opening a
public issue. We aim to acknowledge within a few days.

## Scope notes

- The open-source core (`packages/core`) has **no runtime dependencies** and
  performs no network or filesystem I/O by itself — the runner, provider calls,
  and channels are all injected by the caller.
- Bring-your-own-key: Rein never ships credentials. Keys live in your
  environment (`.env`), never in the repo.
- If you run untrusted code through a hosted setup, isolate it (containers with
  dropped capabilities + seccomp, or stronger). Containers are not a hard
  security boundary on their own.
