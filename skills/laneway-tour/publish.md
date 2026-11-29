# Publishing a tour

Publishing sends a built tour, with its patches, code excerpts, and screenshots, to a tour-web instance, where whoever can read its repository on GitHub can read it.

1. Check that the tour links to its repository on GitHub. `build` takes the link from the `origin` remote, and says when it found none: build again with `--web https://github.com/<owner>/<name>`.
2. Run `laneway-tour publish <tour folder> --repo <repository>`. It publishes to the instance the repository names in `.laneway/tours.json` on its default branch. When it says the repository names none, ask the user which instance to publish to, and pass its address as `--to <instance address>`.
3. When it says the user hasn't signed in to the instance, or their sign-in has lapsed, give the user the command it prints, to run themselves in a terminal, and publish again once they say they've signed in. Never run `sign-in` yourself: signing in is how the user agrees to send tours to that instance.
4. Give the user the address it prints, for the pull request's description; the tool also adds it to `published.json` in the tour's folder. A tour whose commits GitHub doesn't have yet, such as of a branch not pushed, is published as not checked, and checked again as it's read. A tour with no pull requests is kept for 30 days.

Done when the user has the tour's address.
