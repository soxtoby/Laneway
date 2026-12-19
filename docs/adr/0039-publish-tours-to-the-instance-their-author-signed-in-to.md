# Publish tours to the instance their author signed in to

Superseded by [ADR 0043](0043-share-a-changes-screens-in-its-pull-request-and-keep-tours-local.md), which stops publishing tours.

An agent publishes a [Tour](../../GLOSSARY.md) as it opens a pull request, so publishing needs no address. The tour tool publishes to its author's default `tour-web` instance ([ADR 0034](0034-host-tours-on-azure-for-whoever-can-read-their-repository.md)), unless told another. Until they choose one, that's Laneway's own, `https://tour.laneway.dev`, which Laneway publishes to as well.

- The tool sends an instance a tour or a token only once its author has signed in to it, by entering a code at GitHub that the tool gives beside the instance's address: that's how they agree to send tours there. Laneway's own is no exception.
- Publishing signs in first where it needs to. In a terminal, it waits for the code. Where no one can answer, as when an agent runs it, it keeps the code and ends, for the agent to pass on; publishing again finishes signing in.
- In a terminal, signing in asks whether to make the instance the default, suggesting yes until the author has chosen one and no for one in place of their choice. `--make-default` skips asking, and is the only way to choose where no one can answer.
- Signing in names any other instance, so nothing else has to: no repository or agent holds its address.
- The tool adds each address it publishes to `published.json` in the tour's folder, since nothing else lists them.

## Considered Options

- The instance named in a file in the repository: a setting to keep for a team, when each person signs in anyway, and a short name for its default branch can resolve to a tag anyone can push.
- Laneway's settings: authors without Laneway couldn't publish.
- Each sign-in, or the first, becoming the default: signing in to a test instance, such as one running locally, would send every later tour there.
- No default until the author chooses one: an agent's first publish stopped to ask for an address that's usually Laneway's own.
- Signing in only with a command the author runs in a terminal: an agent's first publish to an instance stopped for them to run it, only to enter the same code at GitHub.
- Waiting for the code where no one can answer: an agent's command usually times out before its author has entered it.
- GitHub's web flow, through the instance: the instance would hold each author's renewal token, which only their own machine holds now.

## Consequences

- An agent's first publish to an instance ends with a code for its author, and it publishes again once they've entered it.
- An author whose tours belong on their own instance sees Laneway's address beside their first code, and chooses theirs instead of entering it.
- GitHub's page names the instance's App, not the instance, so an author relies on the address the tool gives beside the code.
- The tool takes a terminal to mean someone can answer, so where it sees none, authors choose the default with `--make-default`.
