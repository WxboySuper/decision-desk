# Primary presentation notes

Decision Desk Simulator uses original Studio Command broadcast graphics. Boards are composed from the simulator's own
live game state: party color blocks, Barlow Condensed headlines, IBM Plex Mono figures, a dark broadcast field and an
original Decision Desk mark. No real network's footage, artwork or trade dress is used as a design reference.

The game's simplified statewide rules differ from an actual party calendar. Its labels distinguish a projected state
winner, estimated delegates from unfinished counts, delegates secured from finished counts, and a clinched nomination.
A state call never awards the entire delegation unless the allocation rule and votes actually do so.

Theme colors apply to the control bars and surrounding site. Broadcast maps and projection art carry their own
Studio Command palette. Preview fixtures accept `silent=1` to test animation without playing audio or altering saved
music preferences.

## Vote counting

New primary seasons (version 3) and general elections use `countyReportingParts` for county reporting times: state-specific
first returns, mail-first probability, urban-dependent election-day batches, and late ballots. Primaries offset these
times to each contest's calendar date. The common `Game` engine releases and totals the batches in solo games and
multiplayer.

Primary vote preferences and forecasts remain multi-candidate: regional coalitions, home-state support, polling error,
and different voting-method electorates. The forecast uses reported county/type returns and estimated outstanding
ballots, never hidden final votes. Calls do not change votes or allocate delegates. Finished counts allocate delegates;
unfinished counts provide estimates.

Overlapping historical mail/late profile shares are normalized for new primary seasons so every ballot belongs to one
reporting type. Existing general-election scenarios and primary versions 1 and 2 retain their original random streams
and results. Version 3 requires multiplayer protocol 8; older rooms continue to replay under their saved version.
