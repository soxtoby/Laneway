# Publish tours to the instance their author signed in to by hand

An agent publishes a [Tour](../../GLOSSARY.md) as it opens a pull request, so publishing needs no address. The tour tool publishes to the `tour-web` instance its author signed in to last ([ADR 0034](0034-host-tours-on-azure-for-whoever-can-read-their-repository.md)), unless told another.

- An author signs in to an instance by hand, with the tool's `sign-in` command, before it gets a tour or a token from them. Publishing never signs in.
- Signing in names the instance, so nothing else has to: no repository or agent holds its address.
- The tool adds each address it publishes to `published.json` in the tour's folder, since nothing else lists them.

## Considered Options

- The instance named in a file in the repository: a setting to keep for a team, when each person signs in anyway, and a short name for its default branch can resolve to a tag anyone can push.
- Laneway's settings: authors without Laneway couldn't publish.
- Asking before publishing somewhere new: agents run the tool where no one can answer.

## Consequences

- The first publish waits for its author to run `sign-in` themselves, in a terminal.
- Someone who has signed in to several instances publishes to the last unless they pass `--to`.
