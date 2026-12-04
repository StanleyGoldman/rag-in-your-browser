# rag-in-your-browser

The RAG in your browser Lab: retrieval-augmented generation run end to end in the browser, written for its Post on stanprogram.com. `README.md` says what it is, lists the `make` targets and says how to run them in the dev container (`.devcontainer/`). `docs/architecture.md` maps each stage to its code.

## Practices

- Land every change through a pull request. A ruleset on `main` blocks direct pushes, force pushes and deleting `main`, and requires the `check` job (`make check` in CI) to pass. No approving review is required, so merge once `check` is green. GitHub deletes a pull request's branch when it merges.
- Run `make check` before each push.
- `docs/events.md` is a contract with the pages that host the Lab: renaming or removing a usage event or one of its fields is a breaking change. Adding one is not; say in that page which version it is new in.
- Release from `main` with `make release VERSION=x.y.z` (`release.mjs`).

## Agent skills

### Issue tracker

The maintainer's issues for this repo live in GitHub Issues on `StanleyGoldman/stanprogram` (private). Outside readers report problems in this repo's own Issues, as `README.md` says. See `docs/agents/issue-tracker.md`.
