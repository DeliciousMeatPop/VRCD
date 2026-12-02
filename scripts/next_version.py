#!/usr/bin/env python3
"""Work out the next VR CyberDeck release version. See VERSIONING.md for the rules.

Usage (run from anywhere inside the repo, on any OS):
    python scripts/next_version.py                  # auto: decide from commits since last release
    python scripts/next_version.py --bump minor     # force a bump level
    python scripts/next_version.py --version 2.1.1  # explicit version (validated)
    python scripts/next_version.py --explain        # also print the commits behind the decision
    python scripts/next_version.py --rebuild        # redo the CURRENT version (failed build), no bump

Prints only the version on stdout (so CI can capture it); reasoning goes to stderr.
Exit code 1 means "no valid version" (nothing releasable, or an override broke the rules).
"""
import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
SEMVER = re.compile(r"^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$")
SUBJECT = re.compile(r"^(?P<type>[A-Za-z]+)(?:\([^)]*\))?(?P<bang>!)?:\s")

MINOR_TYPES = {"feat"}
PATCH_TYPES = {"fix", "perf", "refactor", "data", "revert", "security"}
# Never trigger a release on their own (housekeeping, automation, tooling).
IGNORED_TYPES = {"chore", "docs", "ci", "test", "tests", "style", "build", "scripts", "deps"}
LEVELS = {"none": 0, "patch": 1, "minor": 2, "major": 3}


def git(*args):
    r = subprocess.run(["git", *args], cwd=REPO, capture_output=True, text=True)
    return r.stdout.strip() if r.returncode == 0 else ""


def parse(v):
    m = SEMVER.match(v)
    if not m:
        raise ValueError(f"'{v}' is not MAJOR.MINOR.PATCH (digits only, no leading zeros, no 'v')")
    return tuple(int(x) for x in m.groups())


def fmt(t):
    return ".".join(str(x) for x in t)


def last_release():
    """(version tuple, git ref) of the latest release: highest v* tag, else last bump commit."""
    best = None
    for tag in git("tag", "--list", "v*").splitlines():
        try:
            v = parse(tag[1:])
        except ValueError:
            continue
        if best is None or v > best[0]:
            best = (v, tag)
    if best:
        return best
    line = git("log", "-1", "--format=%H %s", "--grep=^chore: bump version to ")
    if line:
        sha, subject = line.split(" ", 1)
        m = re.search(r"bump version to (\S+)", subject)
        if m:
            try:
                return parse(m.group(1)), sha
            except ValueError:
                pass
    pkg = json.loads((REPO / "package.json").read_text(encoding="utf-8"))["version"]
    return parse(pkg), None


def classify(subject, body):
    """Return (level, why) for one commit."""
    if re.search(r"^BREAKING[ -]CHANGE:", body, re.M):
        return "major", "BREAKING CHANGE footer"
    m = SUBJECT.match(subject)
    if not m:
        return "patch", "unprefixed commit"
    t = m.group("type").lower()
    if m.group("bang"):
        return "major", f"{t}! breaking change"
    if t in MINOR_TYPES:
        return "minor", t
    if t in PATCH_TYPES:
        return "patch", t
    if t in IGNORED_TYPES:
        return "none", t
    return "patch", f"unknown type '{t}'"


def commits_since(ref):
    rng = f"{ref}..HEAD" if ref else "HEAD"
    raw = git("log", "--no-merges", "--format=%s%x1f%b%x1e", rng)
    out = []
    for rec in raw.split("\x1e"):
        rec = rec.strip("\n")
        if not rec:
            continue
        subject, _, body = rec.partition("\x1f")
        if re.match(r"^chore: (bump version|update trailer reports)", subject):
            continue
        out.append((subject, body))
    return out


def bump(base, level):
    major, minor, patch = base
    if level == "major":
        return (major + 1, 0, 0)
    if level == "minor":
        return (major, minor + 1, 0)
    return (major, minor, patch + 1)


def die(msg):
    print(f"next_version: {msg}", file=sys.stderr)
    sys.exit(1)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--bump", choices=["auto", "major", "minor", "patch"], default="auto")
    ap.add_argument("--version", default="", help="explicit version; must be valid and >= what the rules compute")
    ap.add_argument("--explain", action="store_true")
    ap.add_argument("--rebuild", action="store_true",
                    help="re-release the current version (latest tag or package.json, whichever is higher) without bumping")
    a = ap.parse_args()

    base, ref = last_release()
    print(f"Last release: {fmt(base)} ({ref or 'package.json'})", file=sys.stderr)

    if a.rebuild:
        pkg = parse(json.loads((REPO / "package.json").read_text(encoding="utf-8"))["version"])
        current = max(base, pkg)
        if a.version:
            try:
                wanted = parse(a.version.lstrip("v"))
            except ValueError as e:
                die(str(e))
            if wanted != current:
                die(f"--rebuild redoes the current version {fmt(current)}, not {fmt(wanted)}")
        print(f"Rebuild: keeping current version {fmt(current)}", file=sys.stderr)
        print(fmt(current))
        return

    level, reasons = "none", []
    for subject, body in commits_since(ref):
        lv, why = classify(subject, body)
        reasons.append((lv, why, subject))
        if LEVELS[lv] > LEVELS[level]:
            level = lv
    if a.explain:
        for lv, why, subject in reasons:
            print(f"  [{lv:5}] ({why}) {subject}", file=sys.stderr)

    if a.bump != "auto":
        level = a.bump if LEVELS[a.bump] >= LEVELS[level] else level
        print(f"Bump forced to at least: {a.bump}", file=sys.stderr)
    if level == "none":
        if not a.version:
            die("nothing releasable since the last release (only chore/docs/ci/test/etc. commits)")
        level = "patch"

    computed = bump(base, level)
    print(f"Rules say: {level} -> {fmt(computed)}", file=sys.stderr)

    if a.version:
        try:
            wanted = parse(a.version.lstrip("v"))
        except ValueError as e:
            die(str(e))
        if wanted <= base:
            die(f"{fmt(wanted)} is not newer than the last release {fmt(base)} (versions only go up)")
        if wanted < computed:
            die(f"{fmt(wanted)} is lower than the {level} bump the commits require ({fmt(computed)})")
        computed = wanted
        print(f"Using explicit version {fmt(computed)}", file=sys.stderr)

    print(fmt(computed))


if __name__ == "__main__":
    main()
