# rag-in-your-browser

The RAG in your browser Lab: retrieval-augmented generation run end to end in the browser, written for its Post on stanprogram.com. `README.md` says what it is, lists the `make` targets and says how to run them in the dev container (`.devcontainer/`).

## Practices

- Land every change through a pull request. A ruleset on `main` blocks direct pushes, force pushes and deleting `main`, and requires the `check` job (`make check` in CI) to pass. No approving review is required, so merge once `check` is green. GitHub deletes a pull request's branch when it merges. There's no merge queue: GitHub offers one only on organisation-owned repos, and this one belongs to a user account.
- Run `make check` before each push.

## Agent skills

### Issue tracker

Issues for this repo live in GitHub Issues on `StanleyGoldman/stanprogram`, not here. See `docs/agents/issue-tracker.md`.
