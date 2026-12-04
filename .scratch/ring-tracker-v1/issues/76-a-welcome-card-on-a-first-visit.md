# 76: A welcome card on a first visit

Status: resolved
Blocked by: 75

## What to build

A first-time rider doesn't know what a ghost pin is, and looks in vain for Turuncu Ring or a daytime Kahverengi bus. On their first visit a card tells them, in two pages, and a **?** on the map brings it back with a third, about RingNerede. The first visit leaves that page out so the rider gets to the map sooner.

- **The card**: a sheet at a phone's bottom, a card in a wide screen's middle, over a dimmed map. It is as tall as the tallest page it shows, so its buttons don't move between its pages; a first visit's card may be shorter than the ?'s. Under the pages: a dot per page it shows, which goes to that page, Back from the second page on, and Next, or Got it on the last page it shows.
  1. **Reading the map**: the two pins, each beside its mark in Mor Ring's colour, and a stop's sign.
     - **A bus icon is a bus with live positions.** Between location updates, the icon keeps moving along the route.
     - **A ghost icon is a guess.** Shows where the bus probably is based on past trips.
     - **Teal signs are bus stops.** Tap one, or search for it, to see when the next buses arrive. Beside it, a stop's sign as the map draws it up close.
     - An unmatched vehicle's pin isn't on it: a day with no timetable has its banner.
  2. **Not on the map**: the two things a rider looks for and won't find.
     - **Turuncu and Turkuaz Ring.** METU's live tracking never lists them, so we have no data to show. Beside it, a Turuncu pin (`#E06438`) and a Turkuaz pin (`#53B0BE`), overlapping, faded, with a ⊘. Neither line is in `data/`: their colours live with the card.
     - **Kahverengi Ring before 18:20.** Until 18:20, EGO runs this route with its own buses, which we can't track. Starting from the 18:20 departure, it will appear on the map. Beside it, the EGO bus drawing. 18:20 is written into the copy, not read from the timetable.
  3. **About RingNerede**, only in the card the ? opens. A first visit never shows it, and nothing else on the page says what it says.
     - **An unofficial project.** RingNerede isn't affiliated with or endorsed by METU or EGO.
     - Arrival times and ghost buses are estimated and may not always be accurate.
     - At the page's foot, the map's credits, each a link: OpenFreeMap, © OpenMapTiles, Data from OpenStreetMap contributors.
- **Got it is the only way out.** No ×, and neither Escape nor a tap outside closes it.
- **Got it is remembered** as one flag on the phone, so the card doesn't come back on a reload or a new tab. Where the phone can't store it, the card shows on every visit. The flag has no version: changing the card doesn't show it again.
- **A ? brings it back** with all three pages, at its first page, under the location button, as a map button in [75](75-round-map-buttons.md)'s look, on a phone and a wide screen alike. It is one of the map's own controls, not something placed over the map. Its icon is Lucide's question mark, which needs a newer lucide-react than the page has.
- **The map credits move to the About page**, so they are reached through the ?. MapLibre's ⓘ goes from the map.
- All of the card's words go in the file with the rest of the rider copy.

The look is on branch `prototype/onboarding`, the stop's line excepted. The branch's variant switcher and its `prototype:onboarding` script stay there.

Rules: [part 7](../spec.md#7-the-two-responses-and-the-page), The page.

## Acceptance criteria

- [x] A first visit opens the card at Reading the map, over the map, with Reading the map and Not on the map only: two dots, and Got it on Not on the map.
- [x] Next, Back and the dots move between the pages, and the buttons don't move between them.
- [x] Got it closes the card, and it stays closed when the page is opened again. Nothing else closes it.
- [x] The ? under the location button opens the card again at its first page, with all three pages: three dots, and Got it on About RingNerede.
- [x] The About page, reached through the ?, links to OpenFreeMap, OpenMapTiles and OpenStreetMap's copyright page, and the map has no ⓘ.
- [x] The test that nothing about the open sheet is stored on the phone checks that, not that nothing at all is.
- [x] Web tests cover the first visit and that it never shows About, moving between pages, Got it being remembered, the ? reopening the card with all three pages, and the About page's OpenStreetMap link.
- [x] Part 7's The page says all of this: the card, the ?, and where the map credits are.
- [x] Checked in a phone-sized and a wide browser window: the first visit's card and the ?'s card both look as on the prototype branch, and the ? matches the other map buttons.
