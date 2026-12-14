# tour-web

Hosts [Laneway Tours](../GLOSSARY.md) on the web, so a reviewer can read a tour from a link in its pull request. Readers sign in with GitHub and read a tour only while GitHub says they can read its repository ([ADR 0034](../docs/adr/0034-host-tours-on-azure-for-whoever-can-read-their-repository.md)). Each tour is checked against its commits on GitHub when it's published, and each open pull request's diff there against the tour's ([ADR 0035](../docs/adr/0035-check-a-tour-against-its-commits-wherever-its-read.md)).

It's one Azure Functions app on the Flex Consumption plan, with a GitHub App of its own, which an organization deploys into its own Azure subscription. A shared instance for other organizations, such as Laneway's own, is the same app with a public GitHub App ([ADR 0040](../docs/adr/0040-seal-each-tour-under-its-repositorys-commits.md)).

## What it keeps

- Each tour's `tour.json` and screenshots, encrypted, in a private Blob Storage container only the app's managed identity reaches. Each tour's key is sealed under its base commit's tree, or its default branch's latest commit's where GitHub doesn't have its base, and its top head's, together with the instance's tours key, so the app opens a tour only with one of those commits, read from GitHub by whoever's reading it, and a copy of its storage opens none without its settings too ([ADR 0040](../docs/adr/0040-seal-each-tour-under-its-repositorys-commits.md)).
- Each tour's title, its pull requests or branches, who published it and when, which GitHub repository it's of (by ID, so a repository later given the same name can't read it), and when it was last opened, unencrypted, for the front page to list.
- Logs of each request and who made it, never a tour's content, in Application Insights.

A tour is deleted three days after the last of its pull requests closes, 30 days after it's published if they'd closed before or it has none (a tour of branches without pull requests), and once no one has opened it for 30 days. Its publisher can delete it sooner, from the front page or with `laneway-tour unpublish <address>`, and so can its repository's administrators, such as its organization's owners, and an administrator of the instance named in the `administratorIds` parameter by GitHub user ID (`gh api users/<login> --jq .id` gives it).

## Setting up an instance

1. **Deploy the template** into a resource group of its own, with placeholder GitHub values for now, and a tours key from `openssl rand -base64 32`:

    ```sh
    az group create -n tours -l <region>
    az deployment group create -g tours -f tour-web/infra/main.bicep \
        -p githubClientId=pending githubClientSecret=pending githubWebhookSecret=<a random secret> sessionKey=$(openssl rand -base64 32) toursKey=<the tours key>
    ```

    Its outputs give the app's address, callback URL, and webhook URL. Pass `publicUrl` for a custom domain. Keep the tours key, such as in a password manager, and pass the same one every time you deploy the template: tours sealed with another can't be opened.

2. **Register a GitHub App** owned by your organization, from [the manifest](infra/github-app.json) with `INSTANCE` replaced by the app's host, or by hand with the same settings:
    - Callback URL: `https://<instance>/auth/callback`. Keep "Expire user authorization tokens" on.
    - Setup URL `https://<instance>/`, with "Redirect on update" on, so installing the App, or changing its repositories, comes back to the instance's front page.
    - Webhook URL `https://<instance>/github/notices`, with the webhook secret from step 1.
    - Repository permissions: Contents, Metadata, and Pull requests, all read-only. Event: Pull request.
    - Only on this account, or Any account for a shared instance. Then turn on **Enable Device Flow**, which the tour tool signs in with, and generate a client secret.

3. **Deploy the template again** with the same tours key, the App's client ID and secret, and its public page (`githubAppUrl=https://github.com/apps/<its name>`), which the instance's front page links to for installing it.

4. **Build and deploy the app**: `bun run build:tour-web` writes the package to `tour-web/dist`, which needs nothing installed:

    ```sh
    cd tour-web/dist && zip -r ../tour-web.zip . && cd ..
    az functionapp deployment source config-zip -g tours -n <app name> --src tour-web.zip
    ```

5. **Install the App** on the repositories whose tours the instance may hold, from the instance's front page or the App's own. Tours can be published only for those, and only by someone who can write to them.

6. **Record the instance** in your own records: its region, its GitHub App, and who owns it.

## The front page

The instance's own address is its front page. Signed in with GitHub, it lists each repository you can read that the App is installed on, with its tours: who published each, when, when it was last opened, and when it'll be deleted. A tour's publisher and its repository's administrators can delete it there, with a moment to undo. Before the App reaches any of your repositories, it says how to install it and how to publish. Its publishing steps give prompts to copy for an agent that name the instance, so the agent publishes there rather than to its author's default instance.

## Publishing

An author signs in to an instance before publishing there, by entering a code at GitHub: that's how they agree to send tours there ([ADR 0039](../docs/adr/0039-publish-tours-to-the-instance-their-author-signed-in-to.md)).

```sh
node <skill folder>/laneway-tour.mjs publish <tour folder> --to https://<instance>
```

Publishing to an instance you haven't signed in to, or whose sign-in has lapsed, names the instance and gives a code to enter at GitHub. In a terminal, it waits for you to enter it. Where no one can answer, as when an agent publishes, it ends there: the agent passes the code on, and publishes again once you've entered it. `sign-in https://<instance>` signs in without publishing. The tool keeps the token and the one that renews it in your user settings (`%LOCALAPPDATA%\laneway-tour` or `~/.config/laneway-tour`), so you don't sign in again for up to six months. An instance that signs in somewhere other than GitHub, such as a GitHub Enterprise Server, needs `--github <its address>`.

`laneway-tour publish <tour folder>` publishes to your default instance, which is Laneway's own, https://tour.laneway.dev, until you choose another; `--to <instance>` names another. In a terminal, signing in asks whether to make the instance your default, suggesting yes until you've chosen one. `--make-default` does without asking, and is the only way where no one can answer.

Publishing prints the tour's address, which goes in its pull request, and adds the address to `published.json` in the tour's folder. A tour whose patches don't match its commits on GitHub is refused. One whose commits GitHub doesn't have yet is published as not checked, and checked again as it's read.

## Running it locally

```sh
bun run dev:tour-web
```

This serves tour-web at http://localhost:47400 with no Azure or GitHub App, against a stand-in for GitHub at the next port. It serves the recipe box the tour tests use, a stack of three pull requests, and publishes a tour of it. It prints the tour's address; sign in on the front page with one click.

Editing the pages, or the packages they're built from, rebuilds them in under a second, and open pages reload. Editing the server restarts it. The recipe box, its tours, and the keys they're sealed with stay in `tmp/tour-web-dev`, so a restart keeps you signed in on the same tour. `--fresh` starts over.

To read your own tours there, give the repository they're of, then publish each with the tour tool:

```sh
bun run dev:tour-web <repository>
node skills/laneway-tour/laneway-tour.mjs publish <tour folder> --to http://localhost:47400 --github http://localhost:47401
```

The first publish signs in with a code to enter at the stand-in's own page, http://localhost:47401/login/device, which says it isn't GitHub. In a terminal, publish waits for the code, then asks whether to make the local instance your default: answer no to keep your tours going where they do. Where no one can answer, as when an agent runs it, it gives the code and ends, and publishing again once it's entered publishes, leaving your default be. The repository is served as the GitHub repository its origin names, unless `--owner` and `--name` say otherwise. Refs named `refs/pr/<number>` stand for open pull requests at their commits.

"author" can write to the repository, "reader" can read it, and "stranger" can't. `--sign-in-as` chooses who signs in to the front page, `reader` unless given, and who publishes is `--publish-as`, `author` unless given. The stranger sees the front page's setup steps. `--port` serves it elsewhere.
