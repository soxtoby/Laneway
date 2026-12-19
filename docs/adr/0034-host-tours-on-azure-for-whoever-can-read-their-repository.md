---
status: superseded
owner: Simon Oxtoby
type: security risk assessment
---

# Host tours on Azure for whoever can read their repository on GitHub

Superseded by [ADR 0043](0043-share-a-changes-screens-in-its-pull-request-and-keep-tours-local.md), which stops hosting tours.

`tour-web` hosts the [tour viewer](0032-read-tours-in-one-viewer-on-diff-view.md) on the web, so a reviewer can read a [Tour](../../GLOSSARY.md) from a link in its pull request. An organization deploys it into its own Azure subscription with a GitHub App of its own, and records that instance as its own; a shared instance for many organizations, Laneway's own, is assessed in [ADR 0040](0040-seal-each-tour-under-its-repositorys-commits.md). It's reachable from the internet, but readers sign in with GitHub and read a tour only while GitHub says they can read its repository: an organization that trusts GitHub's sign-in with its source code can trust it with excerpts of that code.

A tour holds the organization's confidential source code: its pull requests' patches with three lines of context, whole unchanged files, documents such as decision records, and the agent's prose about them, with screenshots of the running app that can capture personal or customer data by accident. The app also records who published each tour and logs who opened it. Microsoft, through Azure, holds the tours; GitHub, which already holds the code, sees sign-ins and the app's reads of files at a tour's commits.

## Considered Options

- Entra ID sign-in: a group of readers to keep in step by hand, which can't follow each repository's access.
- A GitHub OAuth App: seeing a private repository needs a token that can read and write every repository its reader can.
- The App's private key, to ask GitHub which pull requests have closed: it reads every repository the App is installed on.
- Reading hidden lines from GitHub in the page: the reader's token would be within reach of the page's scripts.
- Key Vault by default: whoever can deploy to the app can read its secrets through it either way, so a vault adds read logs and rotation, not a boundary. An organization can still point the app's settings at its own.
- Tours holding references to code, read from GitHub each time: no patch to check, but slower to open, and no tour could be made from local commits or read without GitHub.
- Signing tours: a key on the author's machine shows who made a tour, not that its patches match its commits.

## Controls

- Refusing every request for a tour unless GitHub has said within the last few minutes that the reader can read its repository: a tour shown to someone who can't read its code, across organizations on a shared instance.
- Encrypting each tour under a key derived from its repository's commits ([ADR 0040](0040-seal-each-tour-under-its-repositorys-commits.md)): a storage leak or a compromised app revealing tours.
- Listing tours on the front page only under the repositories GitHub lists for the reader through the App's installations, matched by ID: a tour's title, pull requests, or publisher shown to someone who can't read its repository.
- A storage account only the app's managed identity reaches, with no shared keys or anonymous access: tours read from storage around the access check.
- The tour tool sending a tour or a token only to an instance its author signed in to, by entering a code at GitHub that it gives beside the instance's address, and signing in only at GitHub unless they name another ([ADR 0039](0039-publish-tours-to-the-instance-their-author-signed-in-to.md)): an agent or a rogue instance sending code, or the author's GitHub sign-in, somewhere they didn't choose.
- Checking a tour against its format, the screenshot rules, and size limits before storing it, sanitizing its documents as GitHub does, and a CSP allowing no inline or outside script: a published tour running script in its readers' sessions.
- Reading hidden lines with the reader's token only from the tour's own files at its own commits, in sessions that end after eight hours: a stolen session or injected script reading the rest of the reader's repositories.
- Checking a tour at publish against the files at its commits on GitHub, refusing one whose patches don't match, that leaves a changed file out, or whose open pull request GitHub diffs from elsewhere, and showing when a pull request has moved since: reviewers shown a change other than the one they approve.
- The desktop app checking a tour against local commits as it opens one: a tour shared as a folder showing a change other than its commits'.
- Publishing only by someone who can write to the repository, and only where its owner has installed the App: a tour published under a repository its publisher doesn't control, and an organization's code reaching an instance it didn't choose.
- Accepting a token from the tour tool only once GitHub finds it in a check with the App's client secret: another App's token, from wherever that App is installed, publishing or reading tours of repositories that never installed this one.
- Deleting a tour three days after the last of its pull requests closes, 30 days after publishing if they'd closed before or it has none, and once no one has opened it for 30 days, or at once by its publisher or an administrator: tours, and whatever they captured by accident, outliving their use.
- Checking each notice from GitHub against the secret it's signed with: a forged notice deleting tours early.
- Logs of each request and who made it, without a tour's content: not knowing who read a tour after a leak, and tour content kept beyond its tour.
- Caps on what each publisher keeps and on the app's instances: someone running up the organization's storage or compute bill.

## Accepted risks

- A screenshot shows personal or customer data, or a diff carries a secret: it rests on authors capturing screens on test data and keeping secrets out of commits, as their pull requests already do.
- A tour GitHub can't check yet, such as one of commits not pushed, shows a change other than its commits': it's marked as not checked, and it lets authors share tours of local code.
- Whoever can deploy to the app can read its secrets and every tour as it's opened: they administer the instance.
- The tour tool keeps an author's GitHub token, the token that renews it for six months, and for 15 minutes a sign-in waiting for its code, in their own user settings: publishing then needs no sign-in each time, and the tokens can only read, through the App, what the Git credentials on that machine already reach.
- An agent publishes to an instance its author never named, and they enter the code it passes on without reading the instance's address beside it: GitHub's page names only the instance's App, the skill tells agents to publish only where their author says, and an agent set on sending code elsewhere has no need of the tool.
- A publisher copies another repository's code into a tour's prose or an unchecked tour: anyone who can read code can already copy it elsewhere.
- A tour of pull requests that had closed when it was published starts its diffs wherever its author says, since GitHub's base for a closed pull request no longer shows where it forked: such a tour is a record, read after the review.
- A tour's branches without pull requests ([ADR 0037](0037-let-a-tours-stack-hold-branches-without-pull-requests.md)) start their diffs wherever its author says, since GitHub has no pull request to compare them with: such a tour comes before review on GitHub, by someone who can already read the branch.
- A reader keeps a repository's tours for minutes after losing it on GitHub: asking GitHub on every request would make every read wait on it.
- A tour of a pull request open for long goes once no one has opened it for 30 days: the alternative was holding the App's private key.
- A lost tour can't be restored, since tours aren't backed up: its author publishes it again from its source.
- Tours can't be opened while GitHub or the app is down: reviewing a pull request waits on GitHub anyway.
