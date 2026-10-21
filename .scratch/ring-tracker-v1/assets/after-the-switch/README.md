# after-the-switch

Scripts behind the comparison in [After the switch](../../issues/65-after-the-switch.md). Run from the repo root with `.env` loaded, so `DATABASE_URL` and `LEGACY_DATABASE_URL` are set. All read-only.

```bash
sh .scratch/ring-tracker-v1/assets/after-the-switch/export.sh
python3 -I .scratch/ring-tracker-v1/assets/after-the-switch/fixes.py .scratch/ring-tracker-v1/assets/after-the-switch/extract > .scratch/ring-tracker-v1/assets/after-the-switch/out/fixes.txt
psql "$DATABASE_URL" -f .scratch/ring-tracker-v1/assets/after-the-switch/record.sql > .scratch/ring-tracker-v1/assets/after-the-switch/out/record.txt
python3 -I .scratch/ring-tracker-v1/assets/after-the-switch/early.py missed > .scratch/ring-tracker-v1/assets/after-the-switch/out/early.txt
python3 -I .scratch/ring-tracker-v1/assets/after-the-switch/early.py taken-back > .scratch/ring-tracker-v1/assets/after-the-switch/out/taken-back.txt
```

- `export.sh` → `extract/` (gitignored): the legacy rows from where the new record begins, and the new logger's observations of 13 Oct 2026.
- `fixes.py` → `out/fixes.txt`: legacy fixes missing from the new record, and new fixes legacy never had.
- `record.sql` → `out/record.txt`: the new record's fixes per day, its blind spots with the listings each closed, and buses dropped and listed again within 330 s.
- `early.py` → `out/early.txt` and `out/taken-back.txt`: the window's 5 min since 13 Oct. Ghost buses whose bus left the first stop 5 to 15 min early and drove on, and buses that left 3 to 5 min early and didn't.
