# Decision Desk sound and animation handoff

This document is for the Decision Desk bot. It records the sounds Alex locked on December 24, 2026, and the animation rules and ideas for the work that follows.

This pull request adds the document only. It does not add, replace, or play any sound, and it does not change any animation. Do not put these sounds into the game until Alex asks for that. He tested and chose these clips. A later implementation still has to leave the picture readable, and it must not speed an animation up to fit a sound.

## Locked sounds

| Moment | Sound | Source | License | Length |
| --- | --- | --- | --- | --- |
| House race call | Mini news jingle | [Freesound 670625](https://freesound.org/people/code_box/sounds/670625/), code_box | CC0 | about 5.3s |
| Governor race call | Race call D, "News End Signature" | [Freesound 61322](https://freesound.org/people/mansardian/sounds/61322/), mansardian | CC BY 4.0, credit mansardian | about 10.0s |
| Senate race call | Race call A | [Freesound 156060](https://freesound.org/people/Thejack288/sounds/156060/), Thejack288 | CC0 | about 3.5s |
| President race call | Race call A, same clip as Senate | [Freesound 156060](https://freesound.org/people/Thejack288/sounds/156060/), Thejack288 | CC0 | about 3.5s |
| President secured 270, and a nomination | Pres 270, orchestral news jingle | [Freesound 460424](https://freesound.org/people/Jay_You/sounds/460424/), Jay_You | CC BY 4.0, credit Jay_You | about 9.3s |
| Congress majority secured | Opening D, "Cheesy morning news tune" | [Freesound 272044](https://freesound.org/people/Tuben/sounds/272044/), Tuben | CC0 | about 12.9s |
| Opening | Decision Desk theme, Music 8, "Beyond the Clouds" | [OpenGameArt](https://opengameart.org/content/epic-news-theme-beyond-the-clouds-v2), Matthew Pablo | CC BY 3.0, credit Matthew Pablo | about 140.5s |
| Menu | Decision Desk theme, Music 8, "Beyond the Clouds" | same as the opening | CC BY 3.0, credit Matthew Pablo | about 140.5s |
| Polls close | Full Opening C, "Breaking News Intro" | [Freesound 725056](https://freesound.org/people/LulSayer/sounds/725056/), LulSayer | CC BY 4.0, credit LulSayer | about 19.4s |

House was previously the approved faded Mixkit 3089 clip, the minor-projections sound. On December 24 Alex locked House to the mini news jingle instead. That clip had been penciled in for a news or event card, so that card no longer has this sound assigned.

Opening D was considered for the presidential call. Alex said to keep the orchestral jingle already picked for President secured 270 and a nomination. Do not replace that sound with Opening D.

Opening F, Kevin MacLeod's NewsSting, is out. Alex said to ditch it.

Polls close uses the full Opening C, not the beep-only first 5 seconds. Alex described it this way: it has 13 beeps, each roughly a second after the last, fading. The surrounding music kicks off at 5 seconds, then after a couple more it fades.

## Background music

Background music is a playlist of the music tracks Alex thumbs-upped, on random shuffle and repeat. Short thumbs-up jingles stay out. The playlist is music tracks only.

| Track | Source | License |
| --- | --- | --- |
| Game music 2, Miami Viceroy | [incompetech](https://incompetech.com/music/royalty-free/mp3-royaltyfree/Miami%20Viceroy.mp3), Kevin MacLeod | CC BY 4.0, credit Kevin MacLeod |
| Game music 3, Tech Live | [incompetech](https://incompetech.com/music/royalty-free/mp3-royaltyfree/Tech%20Live.mp3), Kevin MacLeod | CC BY 4.0, credit Kevin MacLeod |
| Game music 4, Food and Drug | [Freesound 488807](https://freesound.org/people/outerandeventhorizon/sounds/488807/), outerandeventhorizon | CC0 |
| Game music 5, Float and Fly | [Freesound 488808](https://freesound.org/people/outerandeventhorizon/sounds/488808/), outerandeventhorizon | CC0 |
| Game music 6, Smooth Science Groove | [Freesound 474906](https://freesound.org/people/outerandeventhorizon/sounds/474906/), outerandeventhorizon | CC0 |
| Menu music 3, loopable main menu music | [Freesound 814256](https://freesound.org/people/its-slava/sounds/814256/), its-slava | CC BY 4.0, credit its-slava |
| Music 6, news beat drum filler | [Freesound 425001](https://freesound.org/people/HoBoTrails/sounds/425001/), HoBoTrails | CC0 |
| Music 7, sport news music | [Freesound 769113](https://freesound.org/people/humanoide9000/sounds/769113/), Luis Humanoide | CC BY 4.0, credit Luis Humanoide |
| Music 8, Beyond the Clouds, the Decision Desk theme | [OpenGameArt](https://opengameart.org/content/epic-news-theme-beyond-the-clouds-v2), Matthew Pablo | CC BY 3.0, credit Matthew Pablo |
| Music 9, Unpretentious Reveal | [Freesound 529380](https://freesound.org/people/Drakensson/sounds/529380/), Sondre Drakensson | CC0 |

Left out of the playlist: Music 10, which was a thumbs up on December 23 and eh on December 24 as Menu music 2. Game music 1, Groundwork, was eh. Menu music 4, Session Beat, was a thumbs down.

Background music should stay soft and not take focus.

## Animation rules

- Never speed an animation up to fit a sound. A sound may start later, finish early, be faded, or keep playing after the picture ends.
- Lengthening an animation is allowed when Alex asks for it. He asked for the race call animation to be longer than it is now.
- Keep text readable for the whole time it is on screen, in both themes.
- Reduced motion still skips to the settled picture.
- The poll-closing countdown stays tied to the clock. It starts 5 seconds before the polls close and reaches :00 as they close. Do not stretch that countdown to cover every beep in Opening C.
- Do not edit Race call A or Music 1 as source files.
- Credits for any shipped third-party sound or music stay in the observer credits, `public/audio` credits, and the README.

## Current picture timing

Race call projection, from `src/ui/projection-beats.ts`:

- Riser starts at 1.35s.
- Winner slam at 1.97s. The winner and the facts currently snap on with a 1ms hard cut.
- First fact at 2.83s, second fact at 3.27s.
- Results layout at 3.70s. That handoff is a 0.2s reveal.
- Settled at 6.60s.

Poll-closing graphic, from `src/ui/PollClosingGraphic.tsx`:

- Countdown for 5 seconds, showing :05 down to :00.
- POLLS CLOSED until 10.2s.
- Transition wipe until 11.6s.
- Results until 17.2s.

The primary night opening card stays on air for 10 seconds (`PRIMARY_NIGHT_OPEN_MS`).

## Animation ideas

These are the directions Alex set, plus ideas still open to discuss. They are not built.

### Race calls

Alex said the race call animation needs to be longer than it is right now, and that it should fade information in better and transition better.

- Make the whole call longer than the current 6.6 seconds, and give each piece time to arrive.
- Fade the state and office in, then fade the winner in on the party color instead of cutting to it.
- Bring the vote share and the margin in one after the other, each with a fade.
- Ease from the winner card into the results layout, and leave the results up long enough to read.
- A longer call gives the longer sounds room. Governor's Race call D is about 10 seconds. House's mini news jingle is about 5.3 seconds. Senate and President use Race call A, about 3.5 seconds, which can finish before the picture does.
- President secured 270 and a nomination use Pres 270, about 9.3 seconds. Congress majority secured uses Opening D, about 12.9 seconds. Those sounds can outlast the picture. Do not shorten the picture to match them, and do not speed the picture up.

### Opening

Alex first asked for the intro animation to become a countdown lining up with the opening. On December 24 at 5:24 PM CT he replaced that: the opening should be a full animation laying out the night, not a countdown, going through different things that lay out the night.

Use the Decision Desk theme under that sequence.

- Start on the Decision Desk title and the election year.
- Move through the poll-closing schedule, in the order the states close.
- Then the races on the ballot, and the ones worth watching.
- Then the balance of power, and the road to 270.
- End by settling onto the map or the desk, and let the theme carry into the background playlist.

The theme is about 140 seconds, so the sequence can take a real stretch of it without using the whole track. This is a new, longer opening, not the 10-second primary night opening card with a countdown on it.

### Polls close

- Start the full Opening C with the closing graphic.
- The beep-only first 5 seconds sit on the existing :05 to :00 countdown.
- At 5 seconds, when the surrounding music kicks in, the card turns to POLLS CLOSED.
- The later beeps and the fade play under the closed card, the wipe, and the results.
- On each of the first five beeps, the countdown digit can punch in, and the edge lights can flash with it. That is an idea, not a decision.
- The file is about 19.4 seconds. It is audible until about 13.5 seconds and then fades. The graphic is 17.2 seconds, so the fade can finish around the end of the results without retiming the countdown.

### Menu

The menu uses the Decision Desk theme. A small title or logo move is enough, and it should not compete with the music. This is an idea, not a decision.

## Out of scope for the implementation that follows

- Do not treat this document as permission to ship the sounds.
- Do not change simulation results, saved games, or the room clock's poll-close moment in order to fit a sound.
- House becoming a major call through an in-app recommendation was noted earlier and is not part of this handoff.
