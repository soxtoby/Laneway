# Publishing a tour

Publishing sends a built tour, with its patches, code excerpts, and screenshots, to a tour-web instance, where whoever can read its repository on GitHub can read it.

1. Check that the tour links to its repository on GitHub. `build` takes the link from the `origin` remote, and says when it found none: build again with `--web https://github.com/<owner>/<name>`.
2. Run `laneway-tour publish <tour folder> --to <instance address>`. The first time, it prints a code for the user to enter at GitHub, and waits up to 15 minutes; pass the code on.
3. Give the user the address it prints, for the pull request's description. A tour whose commits GitHub doesn't have yet, such as of a branch not pushed, is published as not checked, and checked again as it's read. A tour with no pull requests is kept for 30 days.

Done when the user has the tour's address.
