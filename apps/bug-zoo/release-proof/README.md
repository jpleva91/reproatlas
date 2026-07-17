# Packed CLI proof fixture

This fixture locks the external dependency closure used by the M0 packed CLI
integration. The test packs the four local ReproAtlas packages beside this
manifest, copies the manifest and lock into an empty temporary directory, and
runs `pnpm install --offline --frozen-lockfile` there.

Registry packages retain their reviewed integrity hashes. The four `file:`
tarballs intentionally omit byte-level integrity because `pnpm pack` output is
not byte-identical across Linux and macOS; they are generated from the checked
out source in the same isolated proof process and never fetched.

Regenerate `pnpm-lock.yaml` only after rebuilding and packing the four local
packages with their fixed `0.0.0` filenames. Any tarball-content or dependency
change must update the reviewed lock in the same commit.
