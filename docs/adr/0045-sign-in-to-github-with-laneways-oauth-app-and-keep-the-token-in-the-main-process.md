---
status: accepted
owner: Simon Oxtoby
type: security risk assessment
---

# Sign in to GitHub with Laneway's OAuth App, and keep the token in the main process

Laneway's desktop app optionally signs in to GitHub, to show a repository's pull requests beside its branches. It signs in through Laneway's own OAuth App with OAuth's device flow, which needs no client secret, so nothing in the app's source or its builds is confidential. Only the main process holds the token. It reads pull requests and their attachments, looks up commit authors, and posts the comments and reviews the user sends.

The token is a `repo`-scope OAuth token for the person at the keyboard, kept on their computer with their GitHub login and name. It expires within hours, so a refresh token is kept beside it to renew it, which needs no client secret either. Pull requests' titles, descriptions, and conversations, which can hold an organization's confidential code, are read as they're shown and never stored. GitHub receives the names of the repositories and branches asked about, pushed commit IDs and, when the user posts, their message, review decision and any line comments with file paths and positions.

## Considered Options

- A GitHub App with read-only permissions: reads a repository only once its owner or an administrator installs the app there, a personal account's included.
- OAuth's web flow: needs a client secret, which a desktop app can't keep.
- A personal access token pasted into Settings: asks everyone to create, scope, and renew one.
- The token `gh` or Git Credential Manager already holds: takes a credential granted to another app, with whatever scopes it has.
- Fetching pull requests' commits with the token: Git already has credentials for the remote, and a token on a command line shows in the process list.
- Asking GitHub from the renderer: a script injected into the page would read the token.

## Controls

- Asking for a token that expires, and replacing its refresh token at each renewal: a leaked token working for long.
- Keeping both tokens only as the operating system encrypts them for this user, and only in memory where it can't: another user of the computer, a backup, or a synced folder reading it from Laneway's settings.
- Opening only GitHub's own page for the sign-in code, and asking only GitHub's own API: a tampered answer sending the code, or the token, somewhere else.
- Ignoring the settings that point sign-in at another server or OAuth App in a packaged build: an environment variable redirecting a release's sign-in.
- Forgetting both tokens once GitHub refuses to renew the sign-in, or the person signs out: a revoked or stale credential staying on disk.
- Fetching a pull request's commits only from a remote the repository already has, creating no refs: a pull request's details pointing Git at another server, or its commits appearing as branches.
- Sending the token to GitHub's site only for an attachment's address, and asking for the picture where GitHub sends that on without it: a picture's address in a comment, or the storage GitHub keeps pictures in, receiving the token.
- Sanitizing descriptions and comments as Markdown, with pictures downloaded by the main process and links opened in the browser: a pull request's author running script in Laneway.
- Asking who wrote a commit by the commit's ID, and only for commits that were pushed: an author's email, or a commit that was never pushed, reaching GitHub.

## Accepted risks

- The token can write to every repository its person can. Laneway exposes only comments, replies and reviews as writes, checks their destination against the open repository's remote and pins reviews to the commit reviewed. The device flow shows the scope before it's granted.
- Any program running as the person can decrypt the kept tokens, and renew the sign-in for as long as they stay valid: the same holds for Git's own stored credentials.
- Signing out forgets the tokens but leaves them valid at GitHub, the refresh token for six months: revoking them needs the OAuth App's secret, and the person can revoke Laneway in their GitHub settings.
- Anyone can sign in to GitHub as "Laneway" with the public client ID from their own app: the device flow has no way to prove which app asks, and GitHub's page tells the person to enter only a code they asked for.
- Any Markdown Laneway renders, a repository's file included, can name an attachment, which is then asked for as the signed-in person: GitHub learns only that they looked, and the picture shows only to them.
- Fetching a pull request from a fork brings its commits into the repository's object store: they're unreachable and never checked out, and Git prunes them.
