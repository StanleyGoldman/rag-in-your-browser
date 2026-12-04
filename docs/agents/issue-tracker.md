# Issue tracker: GitHub Issues

This repo's issues live in its own GitHub Issues, `StanleyGoldman/rag-in-your-browser`. Run `gh issue` commands from the checkout and they target it.

## Conventions

- **List issues**: `gh issue list`.
- **Read an issue**: `gh issue view <number> --json title,body,labels,state,comments --jq '.title, .body, ([.labels[].name] | join(", ")), (.comments[] | "--- \(.author.login): \(.body)")'`. Plain `--comments` prints nothing for an issue without comments.
- **Create an issue**: `gh issue create --title "..." --body-file <path>`.
- **Comment**: `gh issue comment <number> --body-file <path>`.
- **Labels**: `gh label list` shows the repo's labels; `gh issue edit <number> --add-label "..."` adds one.

## Closing an issue

Work here lands through pull requests. Close an issue from the pull request that finishes it: write `Closes #<n>` in the pull request description (or in a commit message). GitHub closes it when the pull request merges into `main`. A pull request that only touches an issue names it without the keyword (`Part of #<n>`), or the merge closes it early.
