import type { AuthorIdentitySettings } from "@laneway/shared"

/**
 * Whether an email is one of the developer's Author Identities. The history's emails are already mailmapped, and
 * the graph's identities include Git's configured email when no primary is set, so this matches the Engine's
 * involvement check: a case-insensitive comparison of whole addresses.
 */
export function authoredBy({ primary, secondary }: AuthorIdentitySettings, email: string) {
    let address = email.toLowerCase()
    return [primary, ...secondary].some(identity => identity?.toLowerCase() == address)
}
