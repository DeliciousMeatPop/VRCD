# Versioning rules

Releases use `MAJOR.MINOR.PATCH` (semantic versioning). The release workflow picks the number
automatically from the commit messages since the last release, using `scripts/next_version.py`.

## The rules

1. Format is exactly three numbers, e.g. `2.1.1`. No `v` in the version (the git tag is `v2.1.1`),
   no leading zeros, no suffixes.
2. Versions only go up. A release must be newer than the last one. The one exception is **rebuild**
   (below), which redoes the current version without bumping it.
3. The bump is decided by the highest-impact commit since the last release:

| Bump | When | Commit examples |
|---|---|---|
| **MAJOR** (`X.0.0`) | Breaking change: old saves/settings/config stop working or a feature is removed | `feat!: new settings format`, or a `BREAKING CHANGE:` line in the commit body |
| **MINOR** (`x.Y.0`) | New user-visible feature | `feat: multiplayer filter` |
| **PATCH** (`x.y.Z`) | Fixes, data, tweaks | `fix:`, `perf:`, `refactor:`, `data:`, `security:`, `revert:` |

4. Minor resets patch to 0; major resets minor and patch to 0.
5. These commit types never cause a release on their own: `chore`, `docs`, `ci`, `test`, `style`,
   `build`, `scripts`, `deps`. The automated `chore: bump version` and `chore: update trailer reports`
   commits are ignored entirely. If only those exist, the release stops with an error.
6. A commit with no recognised prefix counts as PATCH, so nothing real is silently skipped.
7. Overrides are allowed but still checked: an explicit version must be newer than the last release
   and not lower than the bump the commits require. (Example: commits say minor from `2.0.1`, so
   `2.1.0` or `2.1.1` are fine, `2.0.9` is refused.) Skipping ahead is allowed, going back never is.

## Cutting a release

GitHub, Actions, **Create Release**, Run workflow:

- Leave both fields as they are for a fully automatic version.
- `bump`: force at least patch/minor/major (it can raise the automatic level, never lower it).
- `version`: set an exact number, e.g. `2.1.1`.

The workflow writes the version into `package.json`, commits `chore: bump version to X.Y.Z [skip ci]`
and tags `vX.Y.Z`. The last release is found from the highest `v*` tag, or from the latest bump commit
if there are no tags.

## Redoing a release (failed build, missing platform)

Tick `rebuild` when running **Create Release**. It reuses the current version (the higher of the latest
tag and `package.json`) and never bumps. If that release is already published it stays published and
the assets are re-uploaded; a draft is recreated as a draft.

To retry only the macOS build, run the **Mac Build** workflow with that version instead. It only uploads
the two DMGs and touches nothing else.

## Check before releasing

```bash
python scripts/next_version.py --explain
```

Works on Windows, macOS and Linux. Prints the version on stdout and the reasoning on stderr.

## Writing commits

Start every commit subject with a type and a colon: `feat: ...`, `fix: ...`, `data: ...`. Add `!`
after the type (`feat!:`) for a breaking change.
