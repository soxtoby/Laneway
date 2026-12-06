# Publishing a tour

Publishing sends a built tour, with its patches, code excerpts, and screenshots, to a tour-web instance, where whoever can read its repository on GitHub can read it.

1. Check that the tour links to its repository on GitHub. `build` takes the link from the `origin` remote, and says when it found none: build again with `--web https://github.com/<owner>/<name>`.
2. Run `laneway-tour publish <tour folder>`. It publishes to the user's default instance, or to `--to <instance address>` when the user names another.
3. When it says the user hasn't signed in, or their sign-in has lapsed, give the user the command it prints, to run themselves in a terminal, and publish again once they say they've signed in. Never run `sign-in` yourself: signing in is how the user agrees to send tours to that instance. If `publish` prints a code to enter at GitHub, or asks a question, stop it, and give the user `laneway-tour sign-in <instance address>` to run themselves instead.
4. Put the address it prints in the description of each pull request the tour covers, as a last line `Tour: <address>`, replacing an earlier `Tour:` line: read the description with `gh pr view <number> --json body --jq .body`, and write it with `gh pr edit <number> --body-file <file>`. Without `gh`, give the user the address to add. The tool also adds it to `published.json` in the tour's folder.

A tour whose commits GitHub doesn't have yet, such as of a branch not pushed, is published as not checked, and checked again as it's read. A tour with no pull requests is kept for 30 days.

Done when each pull request's description links to the tour, or the user has its address.
