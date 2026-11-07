# 70: No remembered sheet on a new tab

Status: ready-for-agent

## What to build

A new tab opens with the stop sheet the rider last left open, days ago. A rider opens the page wherever they are, rarely at the stop they last looked at, so the old sheet is in the way.

- **A new tab opens on the bare map.** The phone stores nothing about the open sheet: the stop id kept for it, and what reopens a sheet from it, go.
- **A reload of the same tab still brings back its sheet**, from the tab's history entry, as it does today. A phone that throws a tab in the background away and reloads it shows the rider the sheet they had. A vehicle sheet reloaded this way still goes back to the stop sheet under it.

Independent of [69](69-sheets-that-move.md): either lands first.

Rules: [part 7](../spec.md#7-the-two-responses-and-the-page), The page.

## Acceptance criteria

- [ ] Nothing about the open sheet is stored on the phone, and a new tab opens on the bare map.
- [ ] A reload of a tab with a stop sheet open shows that stop sheet, and Back closes it.
- [ ] A reload of a tab with a vehicle sheet open shows the stop sheet under it, or the bare map.
