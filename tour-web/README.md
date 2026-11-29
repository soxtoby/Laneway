# tour-web

Hosts [Laneway Tours](../GLOSSARY.md) on the web, so a reviewer can read a tour from a link in its pull request. Readers sign in with GitHub and read a tour only while GitHub says they can read its repository ([ADR 0034](../docs/adr/0034-host-tours-on-azure-for-whoever-can-read-their-repository.md)). Each tour is checked against its commits on GitHub when it's published, and each open pull request's diff there against the tour's ([ADR 0035](../docs/adr/0035-check-a-tour-against-its-commits-wherever-its-read.md)).

It's one Azure Functions app on the Flex Consumption plan, with a GitHub App of its own, which an organization deploys into its own Azure subscription. Running a shared instance for other organizations needs its own risk assessment first.

## What it keeps

- Each tour's `tour.json` and screenshots, in a private Blob Storage container only the app's managed identity reaches.
- Who published each tour, which GitHub repository it's of (by ID, so a repository later given the same name can't read it), and when it was last opened.
- Logs of each request and who made it, never a tour's content, in Application Insights.

A tour is deleted three days after the last of its pull requests closes, 30 days after it's published if they'd closed before or it has none (a tour of branches without pull requests), and once no one has opened it for 30 days. Its publisher can delete it sooner with `laneway-tour unpublish <address>`, and so can an administrator named in the `administratorIds` parameter by GitHub user ID (`gh api users/<login> --jq .id` gives it).

## Setting up an instance

1. **Deploy the template** into a resource group of its own, with placeholder GitHub values for now:

    ```sh
    az group create -n tours -l <region>
    az deployment group create -g tours -f tour-web/infra/main.bicep \
        -p githubClientId=pending githubClientSecret=pending githubWebhookSecret=<a random secret> sessionKey=$(openssl rand -base64 32)
    ```

    Its outputs give the app's address, callback URL, and webhook URL. Pass `publicUrl` for a custom domain.

2. **Register a GitHub App** owned by your organization, from [the manifest](infra/github-app.json) with `INSTANCE` replaced by the app's host, or by hand with the same settings:
    - Callback URL: `https://<instance>/auth/callback`. Keep "Expire user authorization tokens" on.
    - Webhook URL `https://<instance>/github/notices`, with the webhook secret from step 1.
    - Repository permissions: Contents, Metadata, and Pull requests, all read-only. Event: Pull request.
    - Only on this account. Then turn on **Enable Device Flow**, which the tour tool signs in with, and generate a client secret.

3. **Deploy the template again** with the App's client ID and secret.

4. **Build and deploy the app**: `bun run build:tour-web` writes the package to `tour-web/dist`, which needs nothing installed:

    ```sh
    cd tour-web/dist && zip -r ../tour-web.zip . && cd ..
    az functionapp deployment source config-zip -g tours -n <app name> --src tour-web.zip
    ```

5. **Install the App** on the repositories whose tours the instance may hold. Tours can be published only for those, and only by someone who can write to them.

6. **Record the instance** in your own records: its region, its GitHub App, and who owns it.

## Publishing

A repository names the instance its tours are published to in `.laneway/tours.json`, committed to its default branch ([ADR 0039](../docs/adr/0039-publish-tours-where-a-repositorys-default-branch-names.md)):

```json
{ "publishTo": "https://<instance>" }
```

A team commits it beside the authoring skill, installed in the repository pinned to the release the instance was built from: `npx skills add soxtoby/Laneway@<tag> --skill laneway-tour --copy`. `--copy` copies the skill rather than linking it, since Git on Windows usually checks symbolic links out as text.

Each author signs in to the instance once, themselves, in a terminal, rather than leaving it to an agent: signing in is how an author agrees to send tours there.

```sh
node <skill folder>/laneway-tour.mjs sign-in https://<instance>
```

It names the instance and gives a code to enter at GitHub. It keeps the token and the one that renews it in your user settings (`%LOCALAPPDATA%\laneway-tour` or `~/.config/laneway-tour`), so you don't sign in again for up to six months. An instance that signs in somewhere other than GitHub, such as a GitHub Enterprise Server, needs `--github <its address>`.

Then `laneway-tour publish <tour folder>`, in a clone of the repository or with `--repo <clone>`, publishes to the instance its default branch names, as last fetched; `--to <instance>` names another. It publishes only to an instance you've signed in to, prints the tour's address, which goes in its pull request, and adds the address to `published.json` in the tour's folder. A tour whose patches don't match its commits on GitHub is refused. One whose commits GitHub doesn't have yet is published as not checked, and checked again as it's read.

## Running it locally

`bun tour-web/scripts/dev.ts <repository>` serves tour-web at http://localhost:47400 against a stand-in for GitHub over a repository on disk, with tours kept in memory. "author" can write to it, "reader" can read it, and "stranger" can't; `--sign-in-as` chooses who signs in. Refs named `refs/pr/<number>` stand for open pull requests at their commits. It prints how to sign in to it, with `--github` naming the stand-in.
