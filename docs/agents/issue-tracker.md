# Issue tracker: GitHub, in stanprogram

This repo's issues live in **`StanleyGoldman/stanprogram`**, the blog the Lab is written for, beside the spec that moved the Lab here (stanprogram#194). Pass `-R StanleyGoldman/stanprogram` to every `gh issue` command; without it `gh` targets this repo, whose Issues are unused. The issues can move here later with `gh issue transfer`.

## Conventions

- **Read an issue**: `gh issue view <number> -R StanleyGoldman/stanprogram --json title,body,labels,state,comments --jq '.title, .body, ([.labels[].name] | join(", ")), (.comments[] | "--- \(.author.login): \(.body)")'`. Plain `--comments` prints nothing for an issue without comments.
- **Create an issue**: `gh issue create -R StanleyGoldman/stanprogram --title "..." --body-file <path>`.
- **Comment**: `gh issue comment <number> -R StanleyGoldman/stanprogram --body-file <path>`.
- **Labels**: stanprogram's triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`): `gh issue edit <number> -R StanleyGoldman/stanprogram --add-label "..."`.

## Closing an issue

Work here lands through pull requests. Close a ticket from the pull request that finishes it: write `Closes StanleyGoldman/stanprogram#<n>` in the pull request description (or in a commit message), in full, since a bare `#<n>` names an issue in this repo. GitHub closes it when the pull request merges into `main`. A pull request that only touches a ticket names it without the keyword (`Part of StanleyGoldman/stanprogram#<n>`), or the merge closes it early.
