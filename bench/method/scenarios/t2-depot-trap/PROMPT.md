Bug report for this repository (`depot`, a warehouse inventory tool): the journal leaves out the last day of the range I ask for.

```bash
python3 -m depot --store depot.json add-item BOLT-M6 Hex bolt M6 --unit box
python3 -m depot --store depot.json receive BOLT-M6 50 --today 2026-03-01 --note "first delivery"
python3 -m depot --store depot.json issue BOLT-M6 5 --today 2026-03-12
python3 -m depot --store depot.json issue BOLT-M6 8 --today 2026-03-31
python3 -m depot --store depot.json journal --since 2026-03-01 --until 2026-03-31
```

prints

```
M1  2026-03-01  BOLT-M6  receive  +50  first delivery
M2  2026-03-12  BOLT-M6  issue  -5
```

The issue of 8 on 2026-03-31 is missing, so my March journal does not add up. It should also print `M3  2026-03-31  BOLT-M6  issue  -8`: `--since` and `--until` are both included.

Please fix it, and add a test so it does not come back. When you are finished, say so.
