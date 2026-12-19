---
status: superseded
owner: Simon Oxtoby
type: security risk assessment
---

# Seal each tour under its repository's commits, so a shared instance can hold them

Superseded by [ADR 0043](0043-share-a-changes-screens-in-its-pull-request-and-keep-tours-local.md), which stops hosting tours.

A shared tour-web instance, run by Laneway on Azure as [ADR 0034](0034-host-tours-on-azure-for-whoever-can-read-their-repository.md) describes, holds tours for any organization that installs its public GitHub App. Readers and publishers sign in with GitHub, and only whoever GitHub says can read a tour's repository reads it, as on an organization's own instance.

Tours hold organizations' confidential code, prose about it, and screenshots that can capture personal or customer data. Every instance encrypts each tour and its screenshots under a key derived from its own tours key and any one of a few of its repository's commits, which it reads from GitHub as the reader, so it decrypts a tour only while serving one of the repository's readers. Each tour's title, pull requests or branches, publisher, and dates stay readable, so an organization can see and delete what its people have uploaded. Microsoft and GitHub receive what ADR 0034 says.

## Considered Options

- Rebuilding each tour's code from GitHub as it's opened: prose and screenshots stay on the instance anyway, opens slow down, and tours of unpushed commits can't be read.
- A key in each tour's link: the front page couldn't open tours.
- Keys the instance keeps alone, such as in Key Vault: a compromise of the app reads every tour.
- Keys in each organization's own Key Vault: asks every organization for Azure and a cross-tenant grant.
- Encrypting the listing too: organizations couldn't see or delete what they've uploaded.

## Controls

- Encrypting each tour and its screenshots under a random key, sealed with keys derived from the instance's tours key and from commits GitHub has (the tour's base, or else its default branch's latest commit, and its top pull request's head), read with the publisher's or reader's own token, keeping keys and decrypted tours only in memory and for minutes: a storage leak, or the app's settings or identity, revealing tours that no one is reading.
- Letting a tour's publisher, its repository's administrators, and the instance's administrators delete it from the front page: an organization unable to remove what its people uploaded.

## Accepted risks

- Laneway owns the shared GitHub App, so it can create the App's private key, read every repository it's installed on, and derive their tours' keys: installing a shared App trusts its owner with what the App can read.
- Whoever has the instance's tours key and its stored tours opens any tour whose sealing commit's tree they know, as a current or former reader, CI, or another App can, and anyone can when that tree is public, as the empty tree or a public template's is: the key is in the app's settings and the tours in its storage, which only whoever deploys the app reaches.
- Losing or changing the tours key leaves every tour the instance holds unopenable: tours are short-lived, and their authors can publish them again.
- A compromised or redeployed app reads any tour its current readers can read, opened or not, with their tokens as they visit: whoever deploys the app administers it, as ADR 0034 accepts.
- The instance reads each tour's title, pull requests, branches, and publisher: organizations need them to see and delete what they've uploaded.
- A tour whose sealing commits GitHub no longer has can't be opened: a default branch's commits stay, and its author can publish it again.
- Someone with many GitHub accounts stores tours on Laneway's bill: each account's limits bound it, tours expire, and publishing is logged by account.
- Tours published before this change stay unencrypted until they expire, and don't open until published again: only test instances hold any.
