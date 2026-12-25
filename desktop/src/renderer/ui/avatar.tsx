import type { BranchContributor, ProviderUser, RemoteImageResult } from "@laneway/shared"
import { createContext, type HTMLAttributes, type Ref, useContext, useEffect, useSyncExternalStore } from "react"
import { Hint } from "./controls"

/**
 * People's pictures, each downloaded once. The page loads nothing from the web itself, so a picture arrives as bytes
 * and shows from an address of the page's own.
 */
export interface Avatars {
    subscribe(listener: () => void): () => void
    /** A picture's address in the page, once it has been downloaded. */
    picture(url: string): string | undefined
    /** Downloads a picture, unless it was asked for before: one that failed isn't tried again. */
    load(url: string): void
    dispose(): void
}

export function createAvatars(read: (url: string) => Promise<RemoteImageResult>): Avatars {
    // Each address asked for, with nothing while it downloads and once it has failed.
    let pictures = new Map<string, string | undefined>()
    let listeners = new Set<() => void>()
    return {
        subscribe(listener) {
            listeners.add(listener)
            return () => {
                listeners.delete(listener)
            }
        },
        picture: url => pictures.get(url),
        load(url) {
            if (pictures.has(url))
                return
            pictures.set(url, undefined)
            void read(url).then(result => {
                if (!result.ok || !pictures.has(url))
                    return
                pictures.set(url, URL.createObjectURL(new Blob([result.bytes as Uint8Array<ArrayBuffer>], { type: result.mimeType })))
                listeners.forEach(listener => listener())
            }, () => {})
        },
        dispose() {
            for (let picture of pictures.values()) {
                if (picture)
                    URL.revokeObjectURL(picture)
            }
            pictures.clear()
        },
    }
}

/** The pictures every avatar draws from; without them, avatars show initials. */
export let AvatarsContext = createContext<Avatars | undefined>(undefined)

let none = () => () => {}

interface AvatarProps extends HTMLAttributes<HTMLSpanElement> {
    /** Their picture's address on the web, when they have one. */
    url?: string
    /** What stands in for the picture: while it downloads, when it can't be, and for someone without one. */
    initials: string
    ref?: Ref<HTMLSpanElement>
}

/** Someone's picture as a small round badge, the same size whether or not the picture shows, so nothing beside it moves. */
export function Avatar({ url, initials, className, ...rest }: AvatarProps) {
    let avatars = useContext(AvatarsContext)
    let picture = useSyncExternalStore(avatars?.subscribe ?? none, () => url ? avatars?.picture(url) : undefined)
    useEffect(() => {
        if (url)
            avatars?.load(url)
    }, [avatars, url])
    return (
        <span {...rest} className={className ? `avatar ${className}` : "avatar"}>
            {picture ? <img src={picture} alt="" draggable={false} /> : initials}
        </span>
    )
}

/** A login's stand-in for its picture: its first letter. */
export function loginInitial(login: string) {
    return ([...login][0] ?? "").toLocaleUpperCase()
}

export interface CommitAuthorUsers {
    subscribe(listener: () => void): () => void
    user(email: string): ProviderUser | undefined
    ask(repositoryId: string, remote: string | undefined, commit: BranchContributor): void
}

export function AuthorAvatar({ users, repositoryId, remote, commit, variant = "commit" }: {
    variant?: "commit" | "stack" | "list"
    users: CommitAuthorUsers
    repositoryId: string
    remote?: string
    commit: BranchContributor
}) {
    let user = useSyncExternalStore(users.subscribe, () => users.user(commit.authorEmail))
    useEffect(() => {
        users.ask(repositoryId, remote, commit)
    }, [users, repositoryId, remote, commit])
    let avatar = (
        <Avatar
            className="commit-author"
            role="img"
            aria-label={`Authored by ${commit.authorName}`}
            url={user?.avatarUrl}
            initials={authorInitials(commit.authorName, commit.authorEmail)}
        />
    )
    if (variant == "stack")
        return avatar
    if (variant == "list") {
        return (
            <li>
                {avatar}
                <span>{commit.authorName || commit.authorEmail}</span>
                <small>{user ? `@${user.login}` : commit.authorName && commit.authorEmail}</small>
            </li>
        )
    }
    return <Hint text={`${commit.authorName} <${commit.authorEmail}>${user ? `\n${user.login} on GitHub` : ""}`}>{avatar}</Hint>
}

/**
 * Up to two initials: the first and last words of the author's name, or the start of their email without a name.
 * A word's first code point is its initial, so a name that starts with punctuation, a decomposed accent, or a letter
 * that upcases to several (ß) gives an odd badge; the hint always shows the whole name, so that isn't handled.
 */
export function authorInitials(name: string, email: string) {
    let words = name.split(/\s+/).filter(Boolean)
    let picked = words.length > 1 ? [words[0]!, words.at(-1)!] : words.length == 1 ? words : [email]
    return picked.map(word => [...word][0] ?? "").join("").toLocaleUpperCase()
}
