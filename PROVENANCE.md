# Provenance

Rein is an **original, clean-room implementation**. The code in `packages/` was
written for this repository — **no source was copied** from any other project.

It distills the mechanisms of a larger, production Loop-Engineering / harness
system — versioned harness manifests, the failure-re-injection loop, and the
provider gateway — into a small, **dependency-free** core that can be read,
tested, and reused in the open. The fuller product — multi-user isolation,
multi-channel IM routing, sandboxed code execution, a desktop app — is **not**
part of this edition. What lives here is the honest, runnable core of the
harness / loop ideas.

If you are evaluating this as a work sample: every mechanism in `packages/core`
is implemented and tested in this repo (`npm test`, zero runtime dependencies).
Nothing in the README describes behaviour that isn't in the code.

## License

Rein is released under the Apache License 2.0 (see [LICENSE](./LICENSE)).
