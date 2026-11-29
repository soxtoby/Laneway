# Publish tours where a repository's default branch names, once signed in there by hand

A team publishes its [Tours](../../GLOSSARY.md) to one `tour-web` instance ([ADR 0034](0034-host-tours-on-azure-for-whoever-can-read-their-repository.md)). The repository names it in `.laneway/tours.json` on its default branch, and the tour tool publishes there unless told another.

- Everyone who clones the repository, and every agent working in it, publishes to the same instance with nothing to set up but signing in.
- The file is read from the default branch, as last fetched from the remote the tour links to, so neither a branch nor another repository can choose where a tour goes.
- An author signs in to an instance by hand, with the tool's `sign-in` command, before it gets a tour or a token from them. Publishing never signs in.
- The tool adds each address it publishes to `published.json` in the tour's folder, since nothing else lists them.

## Considered Options

- Laneway's settings, or the tool's: per person, so each teammate would set it, and Laneway's need Laneway installed.
- Agent instructions such as `AGENTS.md`: a convention the tool can't read, so publishing by hand would still need `--to`.
- The working tree: any branch could send its tour, and its author's sign-in, somewhere else.
- Asking before publishing somewhere new: agents run the tool where no one can answer.

## Consequences

- A repository's instance counts once it's merged and fetched; until then, `--to` names it.
- A clone that hasn't recorded its remote's default branch needs `git remote set-head origin --auto` first.
- The first publish to an instance waits for its author to run `sign-in` themselves, in a terminal, which an agent's shell couldn't wait out anyway.
