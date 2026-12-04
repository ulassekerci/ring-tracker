# 75: Round map buttons

Status: ready-for-agent

## What to build

The map's zoom and location buttons are MapLibre's own square grey boxes, which look nothing like the search box beside them. They take its look.

- **Round, 40 px, in the search box's look**: white, the line colour's edge, the sheet's shadow. Zoom in and out share one pill, with a short line between them that stops short of its edges. The location button is a pill of its own under it.
- **Lucide's icons**, plus, minus and locate-fixed, in the buttons' ink. The location button's centre fills in, in the accent colour, while the map follows the rider, and turns the warning colour when locating fails. While it waits for a position it pulses where MapLibre's spins.
- **No grey on hover**: on a phone it stays on a button after a tap. A keyboard's focus shows as an accent outline.
- Nothing else changes: the same buttons, in the same corner, doing the same things. The map credit stays as it is until [76](76-a-welcome-card-on-a-first-visit.md).

The look is on branch `prototype/onboarding`. It draws the icons in the stylesheet, so it needs no new Lucide version.

Rules: [part 7](../spec.md#7-the-two-responses-and-the-page), The page.

## Acceptance criteria

- [ ] The zoom and location buttons are round 40 px pills in the search box's look, with Lucide's icons, as on `prototype/onboarding`.
- [ ] The location button shows following, failing and waiting as above.
- [ ] No grey stays on a tapped button, and keyboard focus shows.
- [ ] Part 7's The page says how the buttons look and where the look is.
- [ ] Checked in a phone-sized and a wide browser window: the buttons look as on the prototype branch, and zoom and locate work.
