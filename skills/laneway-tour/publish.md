# Publishing a tour

Publishing sends a built tour, with its patches, code excerpts, and screenshots, to a tour-web instance, where whoever can read its repository on GitHub can read it.

1. Check that the tour links to its repository on GitHub. `build` takes the link from the `origin` remote, and says when it found none: build again with `--web https://github.com/<owner>/<name>`.
2. Run `laneway-tour publish <tour folder>`. It publishes to the user's default instance. Add `--to <instance address>`, `--github`, or `--make-default` only when the user asks for them, since they choose where their tours go; when it says the instance signs in somewhere other than GitHub, ask them whether that's their GitHub before adding `--github`. When it says the user has no default instance, ask them for the address of the one to publish to, and whether to publish there from now on, which `--make-default` does.
3. When it ends with a code to enter at GitHub, the user hasn't signed in to that instance, or their sign-in has lapsed. Give them its line as it is, with the instance's address, and publish again once they say they've entered the code. Entering it is how they agree to send tours to that instance, so never enter it yourself. If `publish` waits for the code rather than ending, or asks a question, stop it and carry on the same way: it keeps the code, and a sign-in that's done.
4. Put the address it prints in the description of each pull request the tour covers, as a last line `Tour: <address>`, replacing an earlier `Tour:` line: read the description with `gh pr view <number> --json body --jq .body`, and write it with `gh pr edit <number> --body-file <file>`. Without `gh`, give the user the address to add. The tool also adds it to `published.json` in the tour's folder.

A tour whose commits GitHub doesn't have yet, such as of a branch not pushed, is published as not checked, and checked again as it's read. A tour with no pull requests is kept for 30 days.

Done when each pull request's description links to the tour, or the user has its address.
