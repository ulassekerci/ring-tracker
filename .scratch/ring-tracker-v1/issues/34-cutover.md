# How long do the new and legacy loggers overlap, and what must hold before the legacy one stops?

Type: grilling
Status: open
Blocked by: 33

## Question

The data boundary is settled: the import stops at the instant the new logger's own record begins, so the two never write the same period ([How do the legacy logs get into the new schema?](08-legacy-import.md)). What's open is the operational side.

- **How long both run**, and in which order the new logger, the import, the live side and the public map go live.
- **What gets compared while they overlap.** The new logger's observations and listings against the legacy rows for the same hours: fix counts, listings, starts and trips.
- **What the overlap measures.** Two live rules were tuned on listings the import infers with a 330 s split, while the new logger closes a listing after 10 polls without the plate:
  - A tracker that goes quiet for a few minutes may open a new listing live. Its vehicle can then lose the departure it was expected to drive, or be assigned one due in the next 9 minutes that it won't drive. Should a quick re-listing count as the same listing?
  - The 40-min cap that closes an unfinished trip for sequencing ([How is a start's line decided without upstream colors?](18-start-line-without-colors.md)).
  Which numbers, over how long, settle them?
- **What must hold before the legacy logger is switched off**, and what happens to its database afterwards?
