# Can a geometrically undecided start open a sequencing trip?

Type: research
Status: open
Blocked by: 08

## Question

[How is a start's line decided without upstream colors?](18-start-line-without-colors.md) left this open and said it only matters if [How do the legacy logs get into the new schema?](08-legacy-import.md) sees the same cascade. The import now exists to measure it on.

Its step 4 geometry may only **reject** a start, never pick between candidates, because Lacivert and Mor share their loop. A start it cannot decide is accepted, and step 3 sequencing then treats it as an open trip, which blocks every later start by that vehicle until the trip closes or the 40-min cap expires.

That is how a wrong start costs a right one. Of the 3 Lacivert starts the geometry could not rule out (2025-11-05, 2025-11-21, 2025-12-23), the 2025-11-21 one suppressed a real Kahverengi start behind it. Forbidding an undecided start from opening a sequencing trip would have saved that one, at a cost nobody has measured.

- Over the imported year, how many starts are geometrically undecided? Break down by line group and first stop, separating "no rival group's route comes near this first stop, so the geometry never ran" from "it ran and could not separate them".
- How many later starts does each undecided start suppress, and how many of those would have matched a departure?
- Under the alternative rule — an undecided start is accepted but does **not** open a sequencing trip — what happens to invented trips and departures tracked? Ticket 18's baseline over 2025-09-25..2026-09-13 is 5,898 starts, 1 invented trip, 5,897 of 10,061 departures tracked.
- Does the cascade recur, or is 2025-11-21 the only instance in the year?

**Adopt only if** it cuts invented trips or raises departures tracked without worsening the other.

Not in scope: whether the 40-min sequencing cap should be per line group, and what it becomes under the new logger's real listings. Ticket 18 raised both, and they need the new logger's listings rather than inferred ones.

## Comments

From [What should the expected-vehicle rule do with a listed vehicle that doesn't drive a departure?](14-listed-vehicle-not-driving.md):

- **In the garage now means a stay of at least 2 min** inside the garage polygon, from the first fix of that stay. Step 3's "enters the garage" close uses it, so measure the cascade with that definition.
