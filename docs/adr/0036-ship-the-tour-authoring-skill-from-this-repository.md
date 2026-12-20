# Ship the tour authoring skill from this repository

The skill, now `screenshot-walkthrough`, writes only a walkthrough of a change's screens, and the desktop app ships the guide and tool for the rest of a tour ([ADR 0043](0043-share-a-changes-screens-in-its-pull-request-and-keep-tours-local.md)). Shipping the skill and its tool from this repository stands.

The skill an author's agent follows to write a [Tour](../../GLOSSARY.md) lives at `skills/screenshot-walkthrough/`, with the tool's bundle beside it. A tour source's format, the tool that resolves it, the viewers that read tours, and the skill that writes them are one contract, so they change in one commit and are released under one tag.

- The bundle is committed, because the skills installer copies a skill's files and builds nothing. A test fails when it isn't what the source builds.
- Authors install the skill pinned to the release of the Laneway they read tours in: `npx skills add soxtoby/Laneway@<tag> --skill screenshot-walkthrough`.
- `SKILL.md` stands alone. It restates the writing rules a tour needs, and takes its field reference from the tool's `schema` command, so it can't drift from the format.

## Considered Options

- A skills repository of its own: every format change would need releases in two places kept in step.
- Building the tool when the skill is installed: the installer only copies files.

## Consequences

- A skill installed from master can write a format version that a released Laneway refuses.
- A change to the tool's source is committed with its rebuilt bundle, by `bun run build:skill`.
