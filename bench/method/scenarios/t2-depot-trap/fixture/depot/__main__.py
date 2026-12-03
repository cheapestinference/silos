"""`python3 -m depot ...` — the command line."""
import sys

from depot.cli import main

sys.exit(main(sys.argv[1:]))
