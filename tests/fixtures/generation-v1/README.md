# Original generation oracle

These files are unchanged copies of `src/sim/{generate,data,counties,rng,types}` from
commit `61c9e0d175d62dde12c5523f350925e6ca4458c9`, before versioned generation was introduced.
They are test-only and are not imported by the app.

The compatibility test executes this frozen original generator and generator version 1
in the same runtime, then compares the entire scenario exactly. This preserves checks of
race order, candidates, every vote batch, floating-point estimates, and the random stream
without assuming `Math` transcendental results serialize identically across operating systems
or CPU architectures. Do not update this oracle alongside changes to production generation.
