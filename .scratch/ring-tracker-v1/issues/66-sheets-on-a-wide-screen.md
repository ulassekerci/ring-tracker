# 66: Sheets on a wide screen, and a phone's sheet handle

Status: resolved

## What to build

A sheet as wide as the screen reads badly on a laptop, and on a phone the sheet's handle does nothing and its title scrolls away with its rows.

- **On a wide screen**, 768 px wide and up, the sheets and the stop finder's search are a card in a column at the left of a full-screen map, under the banners. A search box at the top of the column takes the pill's place. The map stays there to tap while the search is open, and a selected stop is centred in what the column leaves of the map.
- **On a phone, the handle goes**, and × is the one way to close a sheet. A pull was built first: down closed the sheet and up grew it to all but 96 px of the map. It was dropped, since the map changed size with the sheet on every frame of a pull, which looked bad and ran slowly.
- **A sheet's title and × stay at the top** as its rows scroll, on a phone and a wide screen alike.

Four layouts were tried on branch `prototype/desktop-sheets`: A, a floating card at the left; B, a docked sidebar; C, a phone-wide sheet at the bottom middle; D, today's. The user picked A.

Rules and numbers: [part 7](../spec.md#7-the-two-responses-and-the-page), The map and The page.

## Acceptance criteria

Wide screen:

- [x] From 768 px wide, a column 380 px wide at the left of the map holds the banners, the search box, the stop finder's search and the sheets. The sheets and the search are cards.
- [x] The search box opens the stop finder's search, and the map stays there to tap: a dot opens its stop's sheet while the search is open.
- [x] A selected stop is centred in what the column leaves of the map.

Phone:

- [x] The stop finder's search still covers the map.
- [x] A sheet has no handle, and × closes it.

Both:

- [x] A sheet's title and × stay at the top as its rows scroll.
