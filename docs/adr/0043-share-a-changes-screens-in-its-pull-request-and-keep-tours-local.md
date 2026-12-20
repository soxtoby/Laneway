---
status: accepted
owner: Simon Oxtoby
type: security risk assessment
---

# Share a change's screens in its pull request, and keep tours on the reader's computer

Laneway no longer hosts or exchanges [Tours](../../GLOSSARY.md). The desktop app generates a Tour of a diff with the reader's own agent and keeps it on that computer. What a pull request shares is a [Walkthrough](../../GLOSSARY.md): the screens its change touches, in its description, written by the author's agent with the `screenshot-walkthrough` skill and attached with GitHub's own tool. `tour-web`, publishing, and opening a Tour from a folder are removed, so this supersedes ADRs [0034](0034-host-tours-on-azure-for-whoever-can-read-their-repository.md), [0039](0039-publish-tours-to-the-instance-their-author-signed-in-to.md) and [0040](0040-seal-each-tour-under-its-repositorys-commits.md).

A Walkthrough holds screenshots of the running app, which can capture personal or customer data by accident, and notes about them. They go to GitHub, which already holds the code, for whoever can read the pull request. A generated Tour holds source code and the same screenshots, and leaves the computer only as its agent's provider already receives the diff.

- A description needs no service to run, sign in to, or assess, and anyone reads it where they already review.
- The description holds each screen's number, title and notes, so a Walkthrough reads as its description stands after edits. Each screenshot holds only its clickable areas, under the letters drawn on it.
- The skill covers only the Walkthrough. The guide for the rest of a Tour, and the tool that builds and checks one, ship in the desktop app, which gives its agent both alongside the skill.

## Considered Options

- Keeping `tour-web` beside the Walkthrough: a service to host, secure and keep assessed for explanations a reader's own agent can generate.
- Screenshots on a ref in the repository: clutters it, when GitHub attaches pictures to a pull request.
- The whole Walkthrough inside each screenshot: Laneway would show a stale copy of the notes people edit.
- Areas in a hidden comment in the description: they go stale when a screenshot is replaced, and an edit can drop them.

## Controls

- The skill has the agent capture screens signed in as a test user, on test data: personal or customer data in a screenshot anyone reading the pull request sees.
- Open: Laneway's shared instance and its GitHub App still run, holding the tours published to them, until they are taken down.
- Open: that GitHub serves a private repository's attachments only to its readers hasn't been checked. A public repository's are readable by anyone with the address, and an attached screenshot keeps its areas.

## Accepted risks

- GitHub may keep an attached screenshot after the description stops showing it: authors capture test data, and GitHub already holds the code.
- A reviewer reads a Tour only by generating one, which sends the diff to their own agent's provider: they chose that provider in Laneway's settings.
