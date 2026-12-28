# Changelog

All notable changes to Decision Desk Simulator. Newest first. Every pull request that changes behavior, the
simulation, the UI or the build adds an entry under **Unreleased** (see `AGENTS.md`). Entries say what a player or
developer would notice, not which files changed. Build numbers come from CI and are not recorded here; refer to a PR
instead.

Sections: **Added**, **Changed**, **Fixed**, **Sim** (anything that changes what a replayed night looks like).

## Unreleased

- Fixed: in the desktop app the update banner sits in its own strip instead of covering Next turn and the other top buttons; on broadcast screens it stays in the bottom corner instead of covering the control room tabs (#195)
- Fixed: the What's new popup on the start screen no longer shows its notes in tiny spaced-out text (#194)
- Fixed: in light theme the local music panel and its toast, the desktop update banner and panel, the desk build tag and the control room seconds are readable (the build tag and seconds were under 4.5:1). (#193)
- Changed: the start screen, tutorial and How to play, the terms gate, saves, What's new, the shortcut sheet, the turn recap, the night report and the shared turn reports follow the light theme, with one summary card and one-click network suggestions. Save and lobby dropdowns are native-looking. Dark theme and the desks are unchanged. (#192)

- Fixed: a spectator who joins a multiplayer room sees the game when the host starts it, instead of staying on the lobby screen with "Join the room first". (#191)
- Changed: multiplayer desks show the race list beside the board for host, guest and spectator, as in solo. Picking a row puts that race on the board. Rows show only calls that have been revealed. (#189)
- Fixed: the disabled scenario seed, station name and dropdowns in the control room's Prep view are readable in light mode, and the disabled "Pin graphic" and "Add to loop" buttons are readable in both themes. (#190)
- Changed: multiplayer screens follow the light theme: the join screen, room lobbies, crew invite and join pages, the turn strip, the turn recap, the shared turn report and the Night report. Notices and the "Waiting for …" line are readable in both themes. Single-player screens are unchanged. (#188)
- Changed: the broadcaster control room uses the standard look in light and dark themes, with the theme toggle in the top bar. On-air program graphics are unchanged and stay dark. Every control, shortcut and label is still there. (#187)
- Changed: the observer watch desk top bar, Explore and race detail follow the light theme, and the race list uses the desk's pill chips, buttons and selects. The on-air board, ticker and chyron are unchanged. The brand subtitle and race-list select labels are no longer cut off at 900 px. (#187)
- Changed: the House districts view bar uses the standard pill tabs for National, State and District view and Map, Tiles and Semicircle, in light and dark themes. (#187)
- Changed: the primary Delegates view fills the window width instead of leaving a blank right third at 1440 px. (#187)

- Changed: secondary text in the light theme is darker on the election and primary desks, so it meets 4.5:1 contrast. Dark theme is unchanged. (#186)
- Changed: the primary desk uses the same standard look as the election night desk in light and dark themes: the top bar, pill tabs, party switch, toolbar, rounded race list and board, call dock, delegate, calendar, news and Calls & score views, and the turn recap. Every control, shortcut, label and call hint is still there. (#186)
- Changed: the election night desk uses the shared standard look in light and dark themes: a top bar with the DECISION DESK mark, pill tabs for the main views and the race desk, rounded panels for the board, the race list, the race desk views and Calls & score, a call dock along the bottom, and a race panel that opens over the board. Every control, shortcut and race list option is still there. (#185)
- Changed: the race analysis panel is built from one shared section list, so new sections can be added without rewriting it. Every section and figure is unchanged. (#184)
- Fixed: a call made when the race was under 1% counted reads "<1% in" on the live board dock, not "0% in". (#182)

- Fixed: the county results card's 2024 margin now matches its 2024 shares and swing. (#183)
- Fixed: the turn recap keeps its Continue button in view on a 1440x900 screen when the vote drops table is long. (#180)
- Fixed: the desk dock and the turn recap show a counted share above zero but under 1% as "<1%" instead of "0%". (#181)
- Fixed: the election desk footer shows "Double-click a state for counties" again while a race is selected on the live board. (#178)
- Changed: Dev builds are released on a timer, every 6 hours when something has changed, instead of after every merge. (#179)
- Fixed: primary nights open the same Race analysis panel as election night, with labels and notes, a call button for every candidate, county returns, trends, vote types and polls. Delegate estimates and what is still out are inside it. (#177)
- Fixed: new rows in Latest vote drops are readable in light mode. (#177)
- Added: call, hold, retract or project too close for the race on the live board from a dock under the graphic. (#176)
- Fixed: race labels can be added and removed straight from the race list (the Label button on each race) and from primary race analysis, and in multiplayer. Saved labels are unchanged. (#175)
- Added: click a county on a broadcast state map for a results card, with a comparison to past elections. (#174)
- Fixed: the control room's race lists show each race's status and marks again, beside the plain-fact reads. (#173)
- Added: keyboard shortcuts on the primary decision desk for returns, calls (number then Enter), races, tabs, map and race list. Press ? to see them.

- Fixed: Campaign news no longer reveals how a primary went before the votes are counted.

- Fixed: a primary race graphic now fills its map with that state and its counties, instead of showing it small among its neighbours.

- Broadcasters can air the president's approval and voters' top issues (#16).

- Broadcasters can air a race's poll average and exit poll beside the counted votes (#15).

- Broadcasters can air how states and counties have swung since 2024, with 2020 alongside and bellwether counties marked (#13).

- Broadcasters can air a race's early, Election Day and late vote against what was expected (#14, #12).

- The confidence explanation now gives the likely final margin range (#23).

- Internal: desk calibration is now measured and tested by race type on current nights (#30).

### Removed
- Rival networks no longer appear anywhere on a broadcast: no calls or too-close notices on graphics, banners, the ticker or the control room. Rival networks games are unchanged. (#162)
- The Rival calls full screen graphic. Rival calls still show on the desk, the ticker and the call list. (#161)

### Sim
- New nights count differently each time: each state runs fast, steady or slow, counties report in a different order, and the early vote can lean well toward either side before election-day ballots arrive. Totals are unchanged, and saved games and older rooms replay as before. (#160)

### Fixed
- The full screen House map on a broadcast shows the national seat count instead of a "Select a state" instruction, and the Turnout tracker and State roundup no longer show 0 votes when one statewide race reports before another. (#163)
- As we stand, President first: the "to win" line under each presidential total is no longer hidden behind the chamber cards, and one aired call reads "1 call". (#163)
- Full-screen boards and event cards no longer overlap or cut off when the bottom bars are on. (#162)
- The on-air delegate count and primary night graphics now follow the count instead of keeping the first totals they showed. (#157)
- Viewer mode (general and primary) is locked to a letterboxed 16:9 picture, like the control room; an empty "0 races called" card no longer airs. (#156)
- Broadcast pictures (On air, Up next, full screen, output window) stay 16:9 and scale as one piece, with black bars instead of stretching during transitions and graphics. (#153)
- Coming up is now a full board: office counts that add up (no zero tiles or bare "13 primaries"), each state large with the races and names on the ballot. Polls just closed uses the same counts. (#152)
- On-air graphics no longer show control-room notes: a call you have not aired looks like any uncalled race on Races to watch, Polls just closed and the ticker, and the you/desk flags are gone. (#151)
- Full screen graphics: names and delegate counts no longer overlap or get cut off. Primary night shows the two parties side by side and says when no delegates are awarded yet; poll closings, race cards, still counting and the last hour fit long names and full lists. (#150)
- Call graphics: the primary delegate count shows again instead of a blank white box, and small labels on winner and nomination cards are larger. (#149)

### Changed
- On primary nights the auto feed, lower third and ticker show races from tonight's primaries only, and no longer preview later nights; delegate counts still cover the season. (#155)
- Race details compare reported vote types with desk expectations and explain current margin shifts without revealing unreported results. (#14)

### Added
- Turnout tracker full screen graphic: each closed state's percent reported, votes in, expected turnout and how finished areas compare. (#159)
- Rival calls full screen graphic: what each network has called and when, beside when your call aired, with who was first. (#158)
- When a primary night wraps up, the control room stops the clock and offers to skip to the next one, naming its date and states. Stay here keeps a "Next primary" button in the header. (#154)
- Presidential and House path boards show each party's route through undecided seats, including vote leaders in open races (#147)
- Broadcast graphics show called results and seats needed for the presidency and House control (#17)

### Fixed
- Full screen graphics with only a few items (closest races, races to watch, state roundup, still counting, top of the hour, primary night) now fill the picture with large type (#146)
- House races use the broadcast scoreboard and call animation. State pages show district results before and after returns, and county percentages fit the table (#142)

### Added
- Broadcast race graphics show when the latest vote batch arrived, its size and which candidate it favored. (#144)
- The overview lists recent rival calls by network and compares call timing when your desk also called the race. (#141)
- Race detail summary labels explain the counted vote share, total votes and current lead (#140)
- Race calls can open with a full-screen station Stinger, including each call in a queue (#143)
- State roundup graphics show reported turnout against the modeled expected total, or say when no estimate is available (#136)
- The counting report compares pace, first counties and early vote margins across consecutive runs of 2, 5 and 10 nights (#137)
- The race panel summarizes public polls and shows each poll's margin with a 95% sampling range beside the average (#134)
- The race panel and broadcast desk explain what feeds model confidence, including poll-free races (#133)

### Sim
- New general-election nights vary each state's reporting pace and delay one large county by hours; generations 1-5 still replay unchanged (#132)
### Added
- Broadcasters can show the ten counties with the most votes left, their estimated vote mix and expected margin. (#135)
- Choose your default broadcast views in Controls. The game also remembers switches you make on the broadcast (#131)
- The still-counting broadcast graphic shows the trailing candidate's estimated share of remaining votes needed to take the lead, or says when it cannot be estimated (#20)

### Fixed
- Primary broadcasts show live races, state totals and closing dates. Auto feed skips empty boards (#145)
- The primary night board's header and poll-closing label now stay inside the frame at 720p and 1080p (#129)

### Added
- New viewer nights open with full-screen Decision Desk boards for poll closings, races to watch, balance of power and the road to 270. The opening can be skipped and does not replay when a night resumes. (#128)
- Observer broadcasts use a shuffled music playlist and recorded race, majority and poll closing cues, with credits in the app and audio documentation (#124)

### Changed
- The viewer's top bar, menus, race panels, audio credits and primary calendar now use the same dark control-room look as the producer, in both light and dark mode (#126)
- Race call graphics fade in over a longer sequence and fill the output picture before settling on results (#124)

### Added
- Press V to open and close the race review panel on the election desk, in turn-based play, in primaries and in the viewer; it is listed under Keyboard shortcuts (#121)

### Fixed
- On-air banners no longer cover board footers, map legends or the primary calendar: the board moves back to make room while banners are up, more for two or three (#95)
- Crew and producer rooms, including full-cycle rooms, now hold for a countdown at every primary poll closing, and the director's "Next poll closing" skip stops at the countdown moment (#125)
- The House county table no longer cuts off the "In" column beside long county names such as Northumberland (#122)
- Long county names in the House county table no longer break in the middle of a word (#120)
- In rival networks games the turn strip text and player names are readable in the light theme, and the Game menu no longer falls off the right edge of a narrower window (#119)
- On very wide screens, primary projections with four or more candidates no longer cut off the last cards, the county table on a primary district board is readable, and call headings no longer touch the top edge (#119)
- On very wide screens, race call headings are no longer cut off and the House county table is readable; county names show again in the House table in the Output window (#118)
- The primary night opening card no longer cuts off a state's races or hides its date behind Close, and the Explore race list's Show more button is readable (#118)
- In Explore on the viewer, race calls no longer open over the page; they stay in the lower banner (#117)
- Primary projections in the viewer stay under the app header and need no button presses (#117)
- The Explore race panel now matches the dark board, the desktop update button no longer covers the game unless an update is ready, race names in the turn recap are readable, and the House winner card no longer shows an empty box before its numbers (#117)

### Changed
- The viewer uses the producer's broadcast picture and a redesigned Explore workspace for live boards and races. (#116)

- The House desk, broadcast and producer graphics share national, paged state and county views. (#115)
- House race lists now identify the lead figure as the margin. (#115)

### Added
- A Keyboard shortcuts button, and the ? key, in the playing desk, watch-only screen and primaries, listing that screen's keys (#112)

### Fixed
- Race results and the Governors at this hour graphic now fit ultrawide broadcast frames without clipping. (#114)
- The House and state heading stays inside its band on ultrawide race calls. (#113)
- Race call projections reveal the results at 7.4 seconds and end at 12 seconds, giving the call more time on screen. (#113)
- In the viewer, animations and transitions fill the broadcast picture only; the app header and controls stay visible (#108)
- In Explore, picking an office in the race list switches the board beside it to the same office (#111)
- Event cards no longer show "0.0%" for a candidate before any votes are in (#111)

### Added
- A save manager: each save shows its kind, races, settings, score and dates, with search, sort and kind filters, duplicate, delete with undo, and export or import of several saves at once. When signed in, saves are marked as on this device, in your account or both, and differing copies are flagged. (#106)
- The Windows desktop app can sign in with your GitHub or Google account and sync saves and portraits. Sign-in happens in your own browser, then returns to the app. (#105)
- Random races in the control room's auto feed take filters on each item: offices, close races (within 2, 5 or 10 points) and a minimum vote in (5, 10, 25 or 50 percent). When nothing matches, the pick widens and the producer sees a note. (#89)

### Fixed
- Call and other on-air animations fill the whole screen in the viewer and the output window: no header, lower third, ticker or side bands until they end. (#107)
- The races-called card covers the whole picture, and a House district map is ready as soon as its race is on air instead of showing "Loading districts" (#107)
- The viewer header menus show their whole choice instead of cutting it off (#107)
- A race call now starts straight on the call animation; the picture behind it no longer shows through first (#107)
- The auto feed can be pinned like any other graphic; A still puts it on air (#110)
- The control room's Graphics view now has an Auto feed button, with Edit loop beside it, and narrow windows no longer cut off the Auto feed tab. (#110)
- Watch-only screen: the name bar, ticker and toolbar now fit small windows, Explore shows its map again, and the desktop updates button no longer covers the ticker. (#104)
- In a small window the on-air picture now scales instead of breaking: the lower bar keeps names and figures, and the night-over, races-called, delegate and correction screens stay readable. Also fixed: a covered percentage on crowded primary projections, a clipped party label on pickup cards, a cut-off district map in House primaries and a stray grey block at the start of projections. (#103)
- - On air, the race view, As we stand, Just closed, Coming up, Pickups, The last hour, Road to 270 and the poll countdown and closing graphics use the picture better: bigger text and cards, no shortened state names, one shared navy look, and no black side bars on poll closings. (#102)
On air, race cards on Races to watch, Closest races and State roundup no longer draw a candidate's vote bar through the next name: each candidate has one line with name, bar and share. Very long names end in an ellipsis, a desk mark sits beside the race title, and the board's header tag stays on one line. (#99)
- On air, the full-screen boards fit above the lower bars and the banner: no overlap, cut-off, empty band or scrolling, and the page number sits in the bottom band. The primary candidate cards keep their portraits inside the frame. (#97)
- On air, race cards on Races to watch, Closest races and State roundup keep every race title whole, with desk marks on their own line. Still counting says no votes are counted yet before the first count. (#97)
- On air, the banner sits above the lower bars, inside the picture, instead of drawing over the rundown and ticker. (#90)
- On air, a stack of two or three banners no longer covers the last rows of the board beneath it: the board's bottom band grows only while the stack is up, so nothing overlaps and no extra band waits when no banner is showing. Event cards, the races-called card and the poll-closing graphic read from across a room, with solid party blocks, heavy condensed figures and no desk controls. (#95)

### Changed
- Senate and House graphics open on the map; your own switch lasts until the app is closed. (#109)
- On air, the rest of the broadcast graphics use the new clean look: the President, Senate, House and Governor maps, race and projection cards, corrections, the closing card, primary race, projection, retraction and delegate graphics, and the night opener. Figures are bigger, parties are solid blocks, and nothing overlaps or is cut off. (#100)
- On air, the lower third and ticker are one slim rail at today's height: a race block with every candidate of a three-way race, a thin vote meter, the poll-closing box, and a balance meter pinned on the ticker row. Figures roll to new results and meters slide. (#98)
- On-air boards set their figures in the heavy condensed display face instead of monospace. Coming up and just closed fill their panel. (#97)
- The on-air lower third and ticker read from across a room: heavy condensed figures, solid party blocks with white figures, and bigger names and labels, in the same space on screen. (#96)
- Broadcast call animations reveal on the alert beats, keep projection text readable, and leave the called race on air with its current results. The build-up shows the state's counties blank, or lights the House district while zooming to it. (#91)
- The control room starts each polls-closing countdown by itself, and all five seconds show after the transition clears. Turn it off with "Start poll countdowns automatically". (#88)
- State roundup, closest races and watchlist boards show six larger race cards a page, with bigger names and figures that use the whole card. (#87)
- The auto feed monitor shows each cut with its transition, instead of jumping to the next picture. (#84)

### Changed
- Random races favour races nobody has called: a called race gets a check-in about 1 pick in 5 by default, and never airs back to back while an uncalled race is ready. (#89)
- Broadcast projections play a new breaking-news sound: a two-second alert that builds into the hit, then fades out on a pulse. (#81)

### Fixed
- On air, the map frame drops its ← National results, map or tiles, and President / Senate / House controls. (#85)
- On a House district map, city names appear only inside the district shown, so Louisville and Lexington no longer float outside a district. (#85)
- On air, not-yet-reporting counties on the House county map use the same dark fill as the statewide map. (#85)
- Candidate names on a state projection's results card are no longer cut off by the vote count. (#80)

### Fixed
- A countdown, call or card taken while the auto feed runs no longer shows the feed's picture first: the graphic comes in from the take and the picture waits behind it. A graphic leaving for the next take, or for the picture behind it, changes in one transition instead of a hard cut. (#79)

### Fixed
- On air, a single race picture fills the 16:9 frame at any window size and drops the map zoom controls, so no "Whole US" button shows on the program output. (#77)
- A finished primary night stays on the board until the next night opens, instead of dropping back to the pre-night view. (#77)
- On air, the picture stops above the lower bars instead of running under them, and the "NEXT POLLS CLOSE" box keeps long state names such as New Hampshire and North Carolina whole. (#77)
- On air, candidate names keep a gap between first and last name, and lower-bar labels no longer run together. (#77)
- On air, no map shows a Whole US, zoom or reset button, on general-election statewide, House, governor and primary pictures alike, and the House seats map drops its select-a-state prompts. (#77)
- "Unread only" in the broadcast notifications stays checked when you switch views. (#78)
- The broadcaster control room holds the clock at each primary night's poll closings, runs the countdown and closing graphic for each one, and names the party primary, the same as a general election. Play at a hold lets the night run on. (#75)
- Primary nights show the polls-closing graphic and its notice on the playing desk and in turn reports, labelled by each party's primary instead of President. (#72)
- As we stand stays off air during a primary, where it read delegate counts as seats and showed zeros and "1990 D NEEDED". It is not offered in the control room, auto feed or observer rotation. (#59)

### Changed
- As we stand comes in two layouts, race bars (default) or President first, chosen with the Balance graphic setting in the control room and the observer broadcast. (#63)
- Primary night bars show only delegates won, candidates rank by delegates, then states won, then votes, and the board names primary season, not election night. Boards drop their station footer while the lower scroll bar is on air. (#63)
- The on-air delegate count fits the broadcast screen: awarded delegates are solid, estimates are striped and labelled, and it drops its footer under the lower scroll bar. (#73)

### Added
- The broadcaster control room's race lists and prep list show up to three plain facts per race in place of the generic tags: margin (Close, Competitive, Running away), how the counted areas compare with their pre-night expectation ("D running ahead of expected by 4 pts" or "On expected"), counting pace against the night's typical pace (fast, slow or stalled), a lead change in the last 30 minutes, a flip from the previous holder, an upset against a Safe or Likely rating, and call confidence. Hover a chip for its reason. (#83)
- The control room's race list filters to races whose lead changed, flipped, upset or near a call, and sorts by the biggest gap from expectation. Waiting labels (Election Day, more counties, a large batch) show only when the missing vote holds up a close race or a near call. (#83)
- Primary season broadcasts air a Primary night board in place of As we stand: each party’s delegates against the number to win, and tonight’s states (called, leading, still to close). (#63)

### Fixed
- Presidential primaries say "presidential" in race lists, lower thirds and graphics, like "Iowa Democratic presidential primary", so they are no longer mistaken for down-ballot races. (#74)
- Leaving a control room or a produced cycle keeps its night in Saves instead of deleting it. A broadcast that fails to resume is kept, not deleted. (#66)
- An update no longer fails with "Couldn’t reopen your control room after the update" for a control room that never went on air, and a stale control-room record no longer blocks an update. (#66, #60)
- In a primary season the broadcast decision desk labels primary races and lists them on its watchlist, pre-night summary and starred-race board. (#70)
- Local music: files you pick or drop are added to the playlist again. (#68)
- An in-app update now saves a broadcast that has not gone on air yet, including its auto feed and other prep, and reopens it. (#71)
- Play in the broadcast control room gets past a primary night's poll-closing hold instead of pausing again at once. (#67)
- The broadcast decision desk always keeps at least five uncalled races on its watchlist. (#62)
- A dev (beta) desktop build checks the Dev update channel unless you pick another. (#53)

### Changed
- The broadcast control room has a Local music button in its top bar, not only in the Sound menu or behind Ctrl+Alt+M. (#68)

### Added
- Broadcast saves: the control room has a Save button (Ctrl+S) and a Saves list. Every broadcast night and full election cycle is autosaved as it plays and listed in Saves, where you can resume, rename or delete it. The start screen offers to resume your latest broadcast. (#66)
- The broadcaster's auto feed loop has a Random races item: set how long each race shows and how long the period runs, and it cuts between closed races without repeating one until the others have had a turn. Crew rooms share it. (#61)
- A state roundup with no state picked is Random: it shows an eligible state (on a primary night, a state with a race; on election night, a state with a closed poll), never repeats until every eligible state has had a turn, and can run as a loop item with its own period and seconds per state. (#65)

- Primary races get a Surprise label when the leader is not the pre-night favourite, or the favourite is well under expectation. The watchlist row says which candidates. (#70)
- The desktop update panel lists every change since your installed version on the Dev or Stable channel, newest first, not only the newest release's notes. If the full list cannot be loaded, it says so and shows the newest notes. (#64)
- An in-app desktop update saves your night first and brings you back to it after the restart: the desk, station view, cycle, broadcaster control room, crew room or multiplayer room. A failed save blocks the update. Broadcast screens show the update as a small corner notice, and the on-air output window stays clean. (#60)
- The website's Get the Windows app link downloads the installer directly. (#52)
- Night difficulty and the station's decision desk accept Random. The seed picks them, the night stays hidden until its report, and the same seed replays the same night. (#51)
- A What's new list on the start screen shows recent highlights for players. (#48)
- Desktop releases on GitHub and the in-app update prompt list what changed since the previous release. (#44)

### Fixed
- Calm, Wild and Chaos nights keep their difficulty when a broadcast opens in the control room or a crew room is created from its link, instead of falling back to Normal. (#51)
- Maine and Nebraska district presidential races use the statewide candidates, and their county votes add up exactly to the statewide votes on new nights. (#50)
- Multiplayer rooms recover old cached clients whose resume token is rejected by rejoining with a fresh identity, upgrade pre-token rooms to hashed tokens, and keep broadcast rooms from expiring early after viewers disconnect. (#229)
- Night report and saves dialog close buttons now use the same Close label as the other dialogs. (#229)
- Account sign-out (`POST /api/auth/logout`) now enforces the same-origin `Origin` and `X-DD-Sync: 1` CSRF check as cloud sync write endpoints, rejecting cross-site logout attempts with HTTP 403 without clearing the session cookie. (#212)
- All modal dialogs across the playing desk, tutorial, primary night open, observer view, and broadcaster control room now expose `role="dialog"`, `aria-modal="true"`, programmatic labels, keyboard focus trapping, Escape dismissal, and focus restoration, and the primary night opening card includes a visible keyboard-focusable Close button. (#218)
- Watch-party viewers in primary observer broadcasts now see the same "Vote to pause" and "Vote to resume" playback button labels as election-night broadcasts. (#224)
- Multiplayer room reconnects now require a private per-client resume token issued on first join, preventing another player or spectator from reclaiming an existing seat with only a public player ID. (#221)
- Race links in the Scoreboard call log, Turn Report recap and vote-drop tables, and Election Wire alerts now use native keyboard-accessible buttons, and the Election Wire announces incoming alerts via a polite ARIA log region. (#214)
- Added accessible names and toggle states to icon-only buttons across the race board, night report, saves dialog, multiplayer lobby, local music panel, live sidebar, and practice coach, plus explicit labels for the save-name and room-code inputs. (#219)
- Pressing Check for updates in the desktop app now says why it failed instead of doing nothing. (#227)
- Studio Command boards fit long candidate surnames without mid-word wrapping, keep the Road to 270 header and chamber majority plate clear of clipped or covered artwork, and name the decisive state in presidential projections. (#210)
- The desktop output window no longer rebuilds the game from a snapshot on every picture change: it keeps its restored game and updates it in place, so a full election night uses less CPU and keeps a steadier frame rate. Opening the output window during an active graphic or poll-closing card resumes the animation where the control room is instead of restarting it. (#202)
- The control room's delegate count graphic shows its headline and explainer heading in readable dark text on the light grey stage in both monitors. (#185)
- Primary calls, feed cards, projection graphics and pitches now name their party (Democratic or Republican) so both parties' primaries stay distinct. (#183)
- Crew control rooms show the station name readably on the dark header, and station-colored controls compute readable text for any chosen station color. (#183)
- Poll-close alerts are stamped at the poll close time, short crawls render once instead of repeating, and the delegate graphic shows estimated delegates after a projected win and does not claim votes are being counted before any contest. (#183)
- Non-director crew members no longer see Go on air in Prep or pin toggles in Graphics; the director and producer keep pin controls. (#183)
- Prep's Primary calendar separates each date from its state count. (#183)
- Crew control rooms hide the director's clock and transition settings from other crew, and a rejected setting no longer sticks. (#181)
- Starting a crew room over from Prep is director-only, asks first, resets the broadcast for everyone and shows the crew a visible notice. (#181)
- Crew rooms show a working invite link right after creating a room, and the room code or `?bcast=CODE` URL lets a second player join as crew even when typed with different case or spaces. (#180)
- A crew member who drops and rejoins without their browser storage keeps their seat and job with no duplicate ghost entry, and the crew list updates away/back changes live. (#180)
- Crew members' clocks no longer freeze on the first primary night after a stale room-clock snapshot or pong: the header advances with the room clock and Paused appears only when the playout clock reaches the hold. (#179)
- Poll-closing holds at 60x show the same paused time on every crew page instead of clocks disagreeing by minutes while both say Paused. (#179)
- Poll closings played through at a hold now show Played through instead of flipping to Ready replay and leaving three pinned replay prompts at Count complete. (#179)
- Crew broadcasts keep an action that the room rejects after its write epoch rotates: the client resyncs and retries it once instead of dropping a TAKE or showing the write-epoch error at election-night start. (#175)
- Linked control rooms keep up with a 60x election night on slow browsers: catch-up recovers in a few seconds instead of staying "Catching up" for tens of seconds, and poll-closing holds no longer snap the clock forward by the playout delay or label a passed closing as missed, offering the replay pin instead. (#175)
- Election-night broadcasts end on a result instead of stopping at "Count complete": the "That's a wrap." recap opens for the director and crew, and the on-air picture shows the winner and final electoral votes instead of the live mid-count map. (#176)
- Crew cycle rooms no longer freeze both clients at the primaries-to-conventions change or the conventions-to-recap change; conventions, recap standings and election night are prepared from the same room season in small slices so timed stages keep their full length. (#169)
- Crew primary rooms keep every browser in step with the room clock: empty days cross in one step, skips that cross events run at a speed a browser can sustain, Skip ahead waits behind a "Catching up" label while a client is behind, and pausing a skip restores the selected speed. (#163)
- Crew primary browser games catch up with the shared room clock during long gaps between vote events. (#162)
- Crew primary broadcasts continue through poll closes so the local game can count votes and report results. (#161)
- Crew primary clocks jump across empty days at a bounded fast-forward rate, stay paused when the Director pauses, and hold at primary poll closes. The Skip menu pauses playback and offers a next-night jump. (#153)

### Changed
- The desktop control room no longer loads the built-in music tracks while music is off, and its output window reuses its restored on-air view across frames, keeping live control rooms and output windows lighter. (#234)
- The desktop app no longer preloads the unused broadcast display font before the start screen appears, removing about 360 KB from every launch. (#234)
- Start screen, setup, with-friends lobbies, crew room entry screens, settings (including desktop update channels), tutorial and dialogs now use the Studio Command look with the new Decision Desk mark, text at 4.5:1 or better and names that stay readable without breaking mid-word. (#220)
- Broadcast boards, projections, too-close and poll-closing bulletins, lower thirds, event cards, chamber/governor/totals boards and the delegate ledger now use original Studio Command layouts and an original Decision Desk mark; network-derived artwork and unverified images were removed and third-party licences are recorded in `docs/ASSETS.md`. (#210)
- Broadcaster control room and on-air graphics now use the Studio Command look: obsidian and glass chrome, vivid party colors, cyan live data, Barlow Condensed headlines, IBM Plex Mono figures, an original broadcaster mark and a redrawn rising-route Road to 270 banner over token signal fields instead of the old star-and-flag artwork. Station name and color still show on air. (#204)
- Observer and broadcast desks now defer orchestral sound-effect sample loading until sound effects are unmuted, preload only the 24 live stinger notes instead of all 132 recordings, and cap concurrent sample fetches and decodes. (#217)
- Election maps stay smoother during live playback and pointer hover: tooltips update in an isolated overlay without rerendering the SVG map, national county fills only recompute for states with new returns, city label layout is memoized across ticks, and state label anchors are cached across map mounts. (#226)
- Broadcast and multiplayer room pings now answer immediately without queuing behind room mutations or writing room state, and joining or resyncing a broadcast loads the op log in one batched storage read instead of sequential chunk reads. (#223)
- Removed unused imports, unreferenced exports, and dead private declarations across UI, sim, and shared modules with no runtime or simulation behavior change. (#222)
- Pitching to the director confirms "Pitch sent to Director" to the sender, and the director's pitch tray shows an unread badge and plays the notification chime. (#181)
- Crew control rooms stay smoother during live broadcasts: linked monitors refresh at the 5 Hz control-room cadence and delegate standings are reused between vote updates instead of recomputing every frame. (#167)
- Creating a crew broadcast room and moving between its stages no longer rebuilds the show's scenario: the clock builds it only when needed, conventions and recap reuse the primaries oracle, and election night reuses the primaries season. (#165)
- The first screen loads leaner: the welcome screen no longer prefetches the old intro image, and race screens, dialogs, the control room, the tutorial, the portrait editor and the lab load only when opened. (#164)
- Producers can start election-night broadcasts. Crews can also run the full election cycle (see #128 and #130). (#123)
- The standalone Primary season is gone from the start screen and multiplayer: pick Election night or Full election cycle. Saved primary seasons still load. (#125)

### Fixed
- Primary control rooms now show closest and just-closed races, lead changes, upset watches, too-close alerts and a primary correction graphic. (#151)
- Hosting a watch party creates a watch party again, not a regular game. (#125)

### Added
- The website's start screen links to the Windows desktop app downloads, marked beta. (#237)
- Room invite links now open or focus the desktop app straight into the invited room or broadcast invite, and web invite pages offer an **Open in app** option while normal browser invites keep working. (#236)
- The desktop app toggles native fullscreen with F11 or a Fullscreen setting in Desktop updates, and remembers the main window's last size, position and monitor (falling back to the primary monitor if that display is gone). (#235)
- Each published desktop pre-release gets change notes that the app's update panel also shows. (#228)
- CI now runs on GitHub-hosted runners and splits `npm test` into eight parallel shards (and engine calibration into five when the simulation changes) behind one required `CI summary` check; a passing push to main publishes a Dev pre-release, and a manual `workflow_dispatch` or `v*` tag publishes a Stable release, only from the public repository. (#209)
- The Windows desktop app checks GitHub releases for updates with a Stable or Dev channel (default Stable), downloads and installs only when asked, then restarts; prompts stay hidden during broadcasts and offline checks fail silently. Desktop releases use the same commit and CI build number as the web build. (#209)
- Added the Studio Command design foundation: shared color, type and surface tokens, Barlow Condensed / Inter / IBM Plex Mono bundled locally for offline use, and a dark `#070B14` base canvas with tabular numbers. Existing screens keep their current look until the screen restyles land. (#203)
- The Windows desktop build now also produces an unsigned NSIS installer next to the executable, uploaded together as a CI artifact. Nothing is signed, released, tagged or auto-updated. (#202)
- Added an experimental Windows desktop app in `desktop/` (Tauri 2): it bundles the app for offline solo play, connects multiplayer rooms to the live server, and opens a clean on-air output window for OBS capture. (#186)
- A crew can run a full election cycle: host a crew on **Full election cycle** and the room runs the primaries, then the conventions and a recap that everyone watches together, then election night (the director moves each step along). The conventions play on their own timer in the room (#130). Every job gets its screen on primary nights, and nights, delegate counts and nomination graphics can be pitched and aired like any other graphic. Crews use the AI decision desk on a cycle. (#128)
- Producers can run a full election cycle: the control room runs the primaries (desk calls, night-open cards, delegate counts, nomination graphics) and election night with the nominees, and the conventions play as your station's own broadcast. Primaries and election night save as you go and offer to resume. (#126, #127)
- **With friends** is its own tab on the start screen: run a broadcast as a crew, watch a station together, or play as rival networks, and join by pasting a room code or invite link. (#125)
- Crew jobs in a broadcast room: only the director puts shots and full-screen graphics (calls, boards, closings, event cards) on program. Graphics runs the lower third and crawl live, and the producer runs banners and headlines live. Both pitch everything else to the director, who readies a pitch into Up next with one click. The producer gets the race list and the story feed, and the anchor gets a race list with a race card. (#121)
- Broadcast with a crew: **Run with a crew…** in the control room menu starts a shared broadcast with crew and viewer invite links. The director runs the show; Graphics, Producer, Anchor and Decision desk each get their own screen; viewers watch the program full-window. Everyone sees the same night on the same clock, and late joiners catch up without replaying old animations. (#120)
- A crew member can be the decision desk: pick "A crew member makes the calls" before going on air. Their projections, too-close calls and retractions go to Graphics, and nothing airs until Graphics takes it. (#120)
- Broadcaster mode saves your night as you go; after a refresh (or a new build) it offers to resume where you left off, paused. (#118)
- House race calls get their own projection animation: the state's districts, a zoom into the called seat, then the winner card (with PICKUP when the seat changes party). (#116)
- The control room shows the desk's status on every race (awaiting votes, too early, leaning, almost ready, close, desk called · not aired, called), so nothing is unlabelled. (#116)
- Added broadcaster room support for scoped crew and viewer invites, job handoffs, and a backup director. (#119)
- List boards show ten entries per page and turn every eight seconds. Producers can step or hold pages and filter Races to watch, Closest races and Pickups by office. (#116)
- Broadcast → Producer on the start screen opens the broadcaster control room for an election night with your seed, races, station and desk choices. (#114)
- The desk starts the night with a Races to watch list and updates it as votes come in. Hide desk picks from Prep or the race list. (#114)
- The Just closed board shows which states closed, the races at stake, and the desk's on-air projections. The observer shows it after each poll closing. (#114)
- Control the broadcaster desk with rebindable shortcuts. Press ? for the key list. (#114)
- Choose the seed in Prep or copy the current seed and scenario link from the control-room menu. (#114)
- A hidden local-music player (Ctrl+Alt+M, or `?music=local`) plays your own audio files as a looping background playlist instead of the built-in score; files stay in your browser. (#114)
- Broadcaster mode prototype (`/?broadcaster=SEED`): produce your station's election night. The desk's calls wait in a feed and reach air only when you send them, as a graphic, banner, crawl line or batch card. Three control rooms to compare: a preview/program switcher that picks shots from the race board, with optional automation; a rail that cuts straight to air from the election-night sidebar; and a rundown you build as a playlist and play with NEXT or auto-advance. Cuts can use Cut, Wipe, Push, Dissolve or a station Stinger; an ultrawide layout turns on by itself on 21:9 screens (with an override); write your own banners and crawl; the clock holds at poll closings; a recap closes the night. (#114)
- Watching the primaries now has an Explore view: the season calendar stays on screen (filter by party and by President, Senate, governor and House races, with each contest's status and winner), and any contest opens on the stage beside it without the broadcast cutting away. (#106)
- Primary broadcasts show a calendar line under the map: the night on air, then the next dates and the states voting on them. Between calls the map frames that night's states instead of the whole country. (#105)
- Election cycle watch parties: everyone in a room watches the whole cycle on one shared clock, primaries through election night; the host picks "Full election cycle" when creating a watch party. (#104)
- The shared turn report in election cycle rooms now shows delegate standings for both parties, not just the Democrats. (#104)
- Watching an election cycle now looks like the election-night broadcast during the primaries too: station bug, wipes, lower-third rundown with delegate balances, ticker, music, and every call and nomination airs on its own. Conventions and the recap keep the station frame, and quiet days between contest nights are skipped. (#37)
- Full election cycles now hold House, Senate and governor primaries for the selected chambers, then carry winning candidate names into the general races. (#37)

### Sim
- Maine and Nebraska district presidential races on new nights (House geography 3) use the statewide candidates and votes cut from the statewide counties. Saved games, rooms and cycles keep their existing districts. (#50)
- Primary seasons, cycle primaries and primary broadcasts run faster with byte-identical results. (#166)
- Election-night observer nights can now run with a human station desk instead of the AI desk (broadcast rooms with a human decision desk). Nights with the AI desk are unchanged. (#120)
- Observer replays air individual House projections without a separate alert card. (#116)
- Observer broadcasts turn through list board pages between calls. (#116)
- Observer replays rank the Still counting board by the impact of uncalled races. (#114)
- Observer replays show the Just closed board on the first available beat after each closing. (#114)
- Replayed broadcasts identify down-ballot pickups from the party holding the seat and use aired electoral votes to detect presidential control. (#114)
- Down-ballot cycle primary candidates now carry primary colours. Display only: no results change. (#109)
- House primaries in an election cycle are now separate district races with their own candidates and district returns, instead of copies of one statewide race. (#105)
- Down-ballot cycle primaries use independent seeded fields, results and state calendar dates. General election vote totals stay fixed when primary nominees change. (#37)

### Changed
- The start screen is reorganized: Decision Desk and Broadcast tabs at the top, then two columns of one-click choices (no dropdowns). Pick election night, primary season or the full cycle, then toggle President, Senate, House and Governors. Difficulty, help level and turn length are on the main page; the tutorial moves to the header; shake-up seeds sit behind "Try a shake-up"; network and candidate names are under Extras. Watching a station is now the Broadcast tab. (#115)
- Director keeps What's happening beside the Graphics library. Major updates get Ready buttons in alert banners, an unread badge and an optional chime. (#114)
- Up next mirrors On air until you ready a graphic or shot. TAKE GFX airs graphics without changing the picture or interrupting the auto feed. (#114)
- Still counting shows the six uncalled races with the most at stake, including the lead, margin and votes left. (#114)
- Up next plays the selected ready graphic and lets you replay it while the program feed stays live. (#114)
- Set a default auto feed transition for new loop items and apply it to the whole loop. (#114)
- The Director has one searchable Graphics library with pinned favorites. Auto feed uses the same library to add any full-screen graphic, race or smart slot. (#114)
- Watching the primaries, the board and lower third never sit on an empty delegate count: before the polls close they show tonight's races with their fields and closing times, and the delegate line leaves the ticker until delegates are allocated. Each primary night opens 5 minutes before its first polls close, with a new "Tonight" card listing every state voting, by party, with its races, delegates at stake and poll-closing times. (#113)
- Primary broadcasts put the results first: while any state is counting, the observer cycles through races (uncalled first, then called races still counting) and the rundown shows race results; the delegate board and delegate slides wait until the count is in. The board's caption leads with who is ahead and by how much, then the delegates at stake. (#111)
- The primaries now use election night's race list: every presidential, Senate, governor and House primary sits beside the board with the same All/President/Senate/Governor/House chips, status filters and search, in the desk. The calendar shows one card per state again. (#107)
- Senate and governor primaries are named like election night's races ("Alaska — Senate Democratic Primary", not "AK — …"). (#107)
- The observer broadcast's music is now recorded: Kevin MacLeod's “News Theme” while the night is young and “Dangerous” once most races are called, crossfading between them, with orchestral cues (trumpets, horns, strings, flute, tuba, timpani, snare, cymbal) for calls, 270 projections, retractions and the polls-closing countdown. Credits are in the app (ⓘ), the README and `public/audio`. (#101)
- Observer broadcasts use transitions instead of hard cuts: a station-colored wipe covers every change of picture (spotlight cuts, chamber changes, graphics coming on and off air), and every projection gets a short alert card naming the race before its graphic appears, House calls included. (#101)

### Fixed
- The crew Decision Desk gets interactive election maps, the Anchor gets a larger program monitor and election explorer, and Producer opens with the banner composer. Viewer mode centers and scales the broadcast to fit the window. (#122)
- The local-music player can also be opened from the control room's menu (Sound → Local music…), for keyboards or apps that swallow Ctrl+Alt+M. (#117)
- The What's happening drawer starts at the top and scrolls the notification list beneath the filters. (#114)
- Election-night boards and event cards fill the broadcast above the lower third and crawl and stay readable in either theme. As we stand includes Senate holdovers and uses electoral-vote totals. (#114)
- Election-night observer: a House race on air now always opens zoomed into its district's counties, instead of often staying on the statewide district map. (#112)
- The primary board now says which race is on air, as election night does: "NH | SENATE", "SC-01 | HOUSE" or "SC | PRESIDENT", with "DEMOCRATIC SENATE PRIMARY" in the header and the race named in the lower third. (#110)
- A zoomed primary map draws the state on its own, centred like election night's, and sits above the calendar strip instead of under it. (#110)
- Senate, governor and House primaries now look like the presidential ones: every candidate has their own colour on the board, map, legend and rundown; House primaries show the district map; and their projection names the party's nominee ("DEMOCRATIC SENATE PRIMARY") instead of a general-election "HOLD". (#109)
- Watching the primaries, the map opens on the state's counties (the same view as "← Whole US") for the race on air, and stays on that night's state between races. (#109)
- Watching the primaries: Explore is the season calendar again (#107 had swapped in the desk's race list), the map fills with the state on air instead of a wide region, and playback starts at 0.1× speed. (#108)
- Observer primary graphics credit the watched station, not the default network name, when a race is projected. (#106)
- Primary broadcast candidate rows fit fields of five or six candidates without cutting off names, and the "next polls close" box shows a date instead of thousands of minutes. (#105)
- Observer broadcasts: dark mode now matches the rest of the desk, the Explore layout no longer breaks, the ticker and banners use the broadcast graphics' look, and the broadcast shows results as they arrive (map leads and spotlighted races) instead of only the national map. (#97)

### Changed
- Observer broadcasts play call, 270 and polls-closing animations inside the broadcast stage instead of as full-screen cutscenes, so the lower thirds stay on screen. The polls-closing countdown now starts five sim seconds before the polls close and reaches :00 as they close. The “race to watch” card is gone, and the lower-third rundown skips whichever race the main screen is already showing. House races on the main screen now zoom into their district. (#100)

### Added
- Spectators can join election cycle rooms and follow the primaries, conventions and election night without calling races. (#37)
- Observer broadcasts have separate switches for the music and for the sound effects (call, 270, retraction and poll-closing cues), so the music can be off while the cues stay. (#101)
- Observer nights can run slower than 0.1× with new 0.05×, 0.025× and Real time speeds (also available to the host of a watch party). (#101)
- Full election cycle: choose it in setup (or host a cycle room) to play a seeded nomination calendar for one or both parties with primaries and caucuses, delegates (statewide and district pools, unpledged Democratic delegates, varied Republican rules), dropouts, endorsements and configurable campaign news, then the conventions with a roll call and running mates, a recap, and election night with the nominees. One seed drives the whole cycle; your calls never change a result. See docs/election-cycle.md. (#98)
- Watch the cycle: the “Watch the night” option now works with the full cycle, from the first caucus to election night on one station. (#98)
- Multiplayer election cycle rooms (protocol 16): the room plays the primaries together, then election night with the same networks. (#98)
- Observer broadcasts have a lower-third graphics loop above the crawl: chamber balances “at this hour”, key races, and the latest projections on repeat while the main screen follows a story, with a yellow box counting down to the next poll closing. (#99)
- Observer nights open before 6:00 PM and air the opening polls-closing graphic; early in the night the broadcast cuts to newly closed states. The score is now a heavier, drum-driven original arrangement with bigger call, 270, retraction and polls-closing stingers. (#97)
- Spectators: join a player room by code with “Watch as spectator” to follow the night read-only. Spectators see each resolved turn's shared call report, never hidden calls, and never hold up a turn. (#95)
- CI output now shows progress and uses one status format: every step of `npm run build`, `npm test`, `npm run test:engine`, `test:rejoin` and the multiplayer smoke tests gets `[12/47  26%] PASS name  1.7s` lines (RUN lines carry no counter; the percentage only counts finished steps), with the test's own output indented beneath (collapsed into a foldable group on GitHub Actions for passing files, open for failures). Add new test files to `tests/suites.json`.
- Watch parties: host a room where everyone watches the same station's election-night broadcast in sync. The host controls pause and speed, other viewers can vote to pause or resume, and late joiners and refreshes catch up to the room's clock. (#93)
- Observer broadcasts show on-air banners for “first to call”, rival projections and too-close races, plus a “race to watch” card when the director cuts to a close race. (#93)
- Observer broadcasts now have a lower-third ticker and key-races crawl, automatic cuts to the closest uncalled races between calls, the 270 projection graphic, an original synthesized score with a mute button, and a setting to give every call its own graphic or batch minor House calls onto one card. A dev timeline page is at `/?observer-harness=SEED`. (#91)
- A visible "Sign in" button on the start screen and in the desk header (hidden when sign-in is unavailable), with a menu for cloud saves and sign out.
- “Watch the night” on the setup screen: follow a station's decision desk as a broadcast. The desk makes every call, graphics air on their own (poll closings, projections, retractions), and you can pause, change speed, or switch to Explore to browse the map and races. Pick a station name and color, or get one from the seed. (#85)
- Sign in with Google as well as GitHub; the save dialog offers whichever providers are configured, and the sign-in status refreshes immediately after returning from the provider.
- First launch asks players to confirm they are 13+ and agree to the Terms and Privacy Policy before the app loads; it asks again if the terms version changes.
- Terms of Service and Privacy Policy pages at /terms and /privacy, linked from setup and the sign-in area (sources in docs/legal).
- Optional cross-device sync: sign in with GitHub from the save dialog to sync saved nights and portraits between devices; guests are unaffected.
- Rare v5 shake-up nights can put third-party candidates into the presidential race and down-ballot contests. (#89)
- When no candidate can reach 270, the desk says so and the House decides the presidency by state delegation, with a ballot-by-ballot view and a night-report summary. (#89)
- Setup and lobby list seeds (SHAKEUP32, SHAKEUP219, SHAKEUP70) that trigger a deadlock, a third-party lead, or a third-party win. (#89)
- Optional GitHub or Google sign-in can sync saved nights and portraits across devices; guests keep local saves. (#78)
- Observer mode tracks a station desk's calls, retracts and election night events. (#81)

### Sim
- New cycle mode (primary v5 / cycle v1): a procedural calendar, two-party delegate rules with district pools, momentum, dropouts and endorsements, conventions (rare brokered outcomes) and a handoff of the nominees, coalitions, momentum, unity and running mates into the general generator, which keeps using seed `<seed>::general`. Primary v1-4 and generator v1-5 are unchanged. (#98)
- The observer desk now makes its call 10 seconds to a few minutes after it is confident, instead of hours (its call delay was being read as minutes). Replayed observer nights show different call times. (#100)
- Observer nights emit a `pollsCountdown` event five sim seconds before each poll closing and stop there; nothing else about the night changes. (#100)
- Observer nights start five sim minutes before the first polls close (5:55 PM); the night itself is unchanged. (#97)
- Observer nights name the broadcast network after the station; non-observer nights are unchanged. (#85)
- Observer desk calls use only the reporting data available when the desk makes its decision. (#81)

### Sim
- New solo and multiplayer general-election nights use generator v5: about 9% of Normal nights (4% Calm, 13% Wild, 18% Chaos) become a shake-up, roughly a third ending with no one at 270. Nights without a shake-up are identical to v4. (#89)
- V5 adds seeded spoiler, deadlock, plurality, and minor-party majority outcomes while v1-v4 seeds retain their results. (#89)
- V4 difficulty now changes how often races get stronger reporting and batch-tilt situations; Normal and generator versions 1–3 keep their existing output. (#75)

### Fixed
- House district county maps show reported votes for every county portion in new games; existing saves retain their original reporting areas. (#74)

### Sim
- New solo and multiplayer House contests use actual district county membership; prior saves and rooms keep their original simulation. (#74)
- Version 4 scoring rewards correct calls on genuinely uncertain races while accounting for pre-election forecasts at call time (#68).

### Added
- Night difficulty (Calm, Normal, Wild, Chaos) in solo setup and multiplayer lobby, separate from desk assistance; the night report lists the awkward races after the count (v4 nights).
- V4 setup and multiplayer rooms include Calm, Normal, Wild, and Chaos scenario difficulty, with per-race modifiers listed in the post-night report. (#75)
- Scenario-generation guide explains seeded outcomes, generator versions, county reporting and desk assistance (#31).
- Setup and lobby say that seed text has no meaning, it only makes a night repeatable.
- Seed-quality test: archetype draws match their weights and consecutive seeds are uncorrelated (no sim change).
- Scoreboard and race detail show the model's confidence at your call and how decided the race already was, with the uncertainty multiplier your call earned (new nights only) (#69).
- Changelog (this file) and the rule that every PR adds to it.
- CI check that fails a PR touching app, sim, worker or build files without a changelog entry (skip with the `no-changelog` label) (#64).
- Poll cards identify disclosed partisan sponsors (#67).

### Changed
- Removed the bundled third-party election theme and projection sound files, along with the music and sound controls that played them.
- New general-election multiplayer rooms use data model v4; primary rooms remain on v3. (#65)
- Solo primary calls respond sooner to counted vote prefixes while retaining uncertainty in close contests. (#66)
- V4 call confidence responds to reported vote mass, with smoother 10% transitions and small-report changes. (#71)
- New multiplayer primary rooms use generation 4; stored v3 primary rooms keep their existing simulation. (#70)

### Sim
- Multiplayer general-election nights replay with v4 generation while existing rooms retain their stored generator. (#65)
- V4 polls and ratings use prior-world signals with shared error; presidential outcomes are recalibrated and new down-ballot results include prior-known candidate and ticket effects with smaller truth residuals (#67).
- V4 general-election calls use vote-mass evidence and smoother report transitions; a county-basis residual regression was omitted after it showed no calibration benefit. (#71)
- New solo primaries separate polls and county priors from campaign truth and randomized reporting schedules. (#66)
- New multiplayer primary seasons replay with v4 generation; stored v3 rooms retain their original output. (#70)

## 2026-11-16

### Added
- Setup and lobby say that seed text has no meaning, it only makes a night repeatable.
- Seed-quality test: archetype draws match their weights and consecutive seeds are uncorrelated (no sim change).
- Faint build number ("build N · sha") in the Decision Desk heading; CI owns it, `/version.json` now reports `{ id, number, sha }` (#58).

### Fixed
- Down-ballot incumbents now always belong to the party that won the seat last cycle; the "2024 win" and "incumbent" tags can no longer contradict each other (#60).

### Sim
- New solo Senate, Governor and House nights are redrawn: incumbents are chosen from the last-cycle result (#60).

## 2026-11-14

### Added
- Setup and lobby say that seed text has no meaning, it only makes a night repeatable.
- Seed-quality test: archetype draws match their weights and consecutive seeds are uncorrelated (no sim change).
- Data model v4 for all new solo nights: President, Senate, Governor and House (#44, #56). Nothing the decision desk or model reads contains the final answer; prior information and the final result come from separate random streams.
- Structured county geography, storylines, per-night reporting schedules, heavy-tail state misses, and a last-cycle versus actual voting-pattern shift.
- Race list sidebar beside the live board: sort by model confidence, filter (including polls closed and uncalled), click to zoom to a race.
- Your own marks (close race, long haul, almost ready, waiting on a batch / Election Day vote / more counties, projected flip, looks off) and timestamped notes on races.
- Automatic "New Votes" badge on races that received votes in the current turn (turn mode).
- "2024 win" tag next to the incumbent tag.
- Telemetry export, analyzer and lab panel (lab build only).

### Changed
- Model confidence is now a decision score: 0% means it cannot call the race, and a score under 50% never means the other candidate is favored.
- Confidence ramps up with the vote counted, with no 90%+ reads before 10% counted; safe races resolve earlier than close ones.
- Early-vote-heavy counts (for example Florida) get less trust until enough Election Day vote is in.
- Multi-day counts are shortened so long counts finish in a reasonable time.

### Sim
- Solo nights now generate as version 4 (versions 1–3 are unchanged and byte-identical; multiplayer and primaries stay on version 3). Saves from version 4 nights load.


