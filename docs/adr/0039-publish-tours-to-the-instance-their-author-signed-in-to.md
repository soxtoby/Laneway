# Publish tours to the instance their author signed in to by hand

An agent publishes a [Tour](../../GLOSSARY.md) as it opens a pull request, so publishing needs no address. The tour tool publishes to its author's default `tour-web` instance ([ADR 0034](0034-host-tours-on-azure-for-whoever-can-read-their-repository.md)), unless told another.

- An author signs in to an instance by hand, in a terminal, before it gets a tour or a token from them: with the tool's `sign-in` command, or by publishing there, which signs in first.
- Where no one can answer, as when an agent runs the tool, publishing never signs in: it says what the author should run.
- Signing in asks whether to make the instance the default, suggesting yes for the first and no for one in place of another; `--make-default` skips asking. Where no one can answer, only the first becomes the default.
- Signing in names the instance, so nothing else has to: no repository or agent holds its address.
- The tool adds each address it publishes to `published.json` in the tour's folder, since nothing else lists them.

## Considered Options

- The instance named in a file in the repository: a setting to keep for a team, when each person signs in anyway, and a short name for its default branch can resolve to a tag anyone can push.
- Laneway's settings: authors without Laneway couldn't publish.
- Each sign-in becoming the default: signing in to a test instance, such as one running locally, would send every later tour there.
- Publishing signing in wherever it needs to: agents run the tool where no one can enter GitHub's code, and an agent passing the code on would have its author agree to an instance they never chose.

## Consequences

- An agent's first publish waits for its author to sign in themselves, in a terminal.
- The tool takes a terminal to mean someone can answer, so where it can't tell, such as Git Bash's own window, authors choose the default with `--make-default`.
