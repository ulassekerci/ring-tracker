r"""Ticket 09's start-allowance check (10_start_allowance.py on branch research/winter-1705-ring), rerun with the backup's rows.

Usage: RING_EXTRACT_DIR=<extract> python3 start_allowance.py restored.csv > out/start_allowance.txt

<extract> holds history.csv, archive.csv and trips.jsonl from that branch's 01_extract.py and 02_trips.py. restored.csv is
made as in deleted_rows.py. Backup rows whose id is in neither table are appended to a copy of history.csv, so trips stay
as the legacy tables have them and only the lookback before each start sees the deleted rows. Read-only.
"""
import csv, os, shutil, subprocess, sys, tempfile

ROOT = '/Users/ulassekerci/Developer/ring-tracker'
BRANCH = 'research/winter-1705-ring'
SRC = '.scratch/ring-tracker-v1/research/sari-kirmizi-1705-winter'
extract = os.environ['RING_EXTRACT_DIR']

with tempfile.TemporaryDirectory() as tmp:
    code = subprocess.run(['git', '-C', ROOT, 'archive', BRANCH, SRC, 'data'], check=True, capture_output=True).stdout
    subprocess.run(['tar', '-x', '-C', tmp], input=code, check=True)
    merged = os.path.join(tmp, 'extract')
    os.makedirs(merged)
    for name in ('archive.csv', 'trips.jsonl'):
        os.symlink(os.path.join(extract, name), os.path.join(merged, name))
    ids = set()
    for name in ('history.csv', 'archive.csv'):
        with open(os.path.join(extract, name)) as f:
            ids.update(r['id'] for r in csv.DictReader(f))
    shutil.copyfile(os.path.join(extract, 'history.csv'), os.path.join(merged, 'history.csv'))
    with open(os.path.join(extract, 'history.csv')) as f:
        header = next(csv.reader(f))
    with open(os.path.join(merged, 'history.csv'), 'a', newline='') as out, open(sys.argv[1]) as f:
        w = csv.DictWriter(out, fieldnames=header)
        for r in csv.DictReader(f):
            if r['id'] not in ids:
                w.writerow({k: r.get(k, '') for k in header})
    sys.stdout.flush()
    subprocess.run([sys.executable, os.path.join(tmp, SRC, '10_start_allowance.py')], check=True,
                   env={**os.environ, 'RING_EXTRACT_DIR': merged})
