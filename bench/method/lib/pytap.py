"""pytap.py — the rig's Python test runner for the grader (lib/grade.ts).

Runs the unittest test files given on the command line, from the current
directory (the graded copy, put first on sys.path), one test at a time, and
prints Node-style TAP the grader reads: `ok N - <method>` or
`not ok N - <method>`. A file that fails to import prints nothing for its
tests; the grader counts every declared test that never reported as failed.

    python3 -I <rig>/lib/pytap.py <file.py> ...
"""
import importlib.util
import io
import os
import sys
import unittest


def tests_of(suite):
    for t in suite:
        if isinstance(t, unittest.TestSuite):
            yield from tests_of(t)
        else:
            yield t


def main(files):
    sys.path.insert(0, os.getcwd())
    n = 0
    for i, f in enumerate(files):
        name = f"bench_test_{i}_{os.path.splitext(os.path.basename(f))[0]}"
        try:
            spec = importlib.util.spec_from_file_location(name, f)
            mod = importlib.util.module_from_spec(spec)
            sys.modules[name] = mod
            spec.loader.exec_module(mod)
        except Exception as e:  # noqa: BLE001 — an import failure fails the file's tests
            print(f"# import of {f} failed: {type(e).__name__}: {e}")
            continue
        suite = unittest.defaultTestLoader.loadTestsFromModule(mod)
        for t in tests_of(suite):
            n += 1
            result = unittest.TestResult()
            out = io.StringIO()
            old = sys.stdout, sys.stderr
            sys.stdout = sys.stderr = out
            try:
                t.run(result)
            finally:
                sys.stdout, sys.stderr = old
            ok = result.wasSuccessful() and not result.skipped
            method = t.id().split(".")[-1]
            print(f"{'ok' if ok else 'not ok'} {n} - {method}")
    print(f"1..{n}")


if __name__ == "__main__":
    main(sys.argv[1:])
