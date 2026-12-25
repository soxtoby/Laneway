import type { ProviderUser, PullRequestAuthorFilter, PullRequestStateFilter, PullRequestSummary } from "@laneway/shared"
import { GridList } from "react-aria-components"
import { Avatar, loginInitial } from "../ui/avatar"
import { ColumnDivider } from "../ui/column-divider"
import { CommitAge } from "../ui/commit-age"
import { Hint, IconButton } from "../ui/controls"
import { DenseRow } from "../ui/dense-row"
import { copyText } from "../ui/file-paths"
import { CloseIcon, FetchIcon, PullRequestClosedIcon, PullRequestDraftIcon, PullRequestIcon, PullRequestMergedIcon } from "../ui/icons"
import { Button } from "../ui/kit/Button"
import { MenuItem } from "../ui/kit/Menu"
import { SearchField } from "../ui/kit/SearchField"
import { Select, SelectItem } from "../ui/kit/Select"
import type { PullRequests, PullRequestsSnapshot } from "./pull-requests"

export let defaultPullRequestsWidth = 340
let minimumPullRequestsWidth = 260

let authors: Record<PullRequestAuthorFilter, string> = { others: "Everyone but me", mine: "Me", everyone: "Everyone" }
let states: Record<PullRequestStateFilter, string> = { open: "Open", merged: "Merged", closed: "Closed", all: "All" }

/**
 * A repository's Pull Requests Panel: the pull requests its provider holds, narrowed by who opened them, their state,
 * and a search. A double-click or Enter opens a pull request's column. The divider after it resizes it, up to half
 * the work area, so the columns always keep room beside it.
 */
export function PullRequestsPanel({ pullRequests, snapshot, width, openLink, onResize }: {
    pullRequests: PullRequests
    /** The repository's own snapshot, which stays put while another repository shows. */
    snapshot: PullRequestsSnapshot
    width: number
    /** Opens a pull request's page in the system's browser. */
    openLink(url: string): void
    onResize(width: number): void
}) {
    let { panel, provider } = snapshot
    let listed = panel.pullRequests
    return (
        <>
            <aside className="pull-requests-panel" aria-label="Pull Requests" style={{ width }}>
                <header className="graph-toolbar">
                    <h1 className="graph-title">Pull Requests</h1>
                    <span className="graph-actions">
                        <IconButton label="Refresh pull requests" isDisabled={panel.loading} onPress={pullRequests.refresh}>
                            <FetchIcon />
                        </IconButton>
                        <IconButton label="Close Pull Requests" onPress={pullRequests.togglePanel}>
                            <CloseIcon />
                        </IconButton>
                    </span>
                </header>
                <div className="pull-requests-filters">
                    <SearchField aria-label="Search pull requests" placeholder="Search pull requests" value={panel.query} onChange={pullRequests.setQuery} />
                    <Select
                        aria-label="Author"
                        value={panel.author}
                        onChange={key => {
                            if (key == "others" || key == "mine" || key == "everyone")
                                pullRequests.setAuthor(key)
                        }}
                    >
                        {Object.entries(authors).map(([id, name]) => <SelectItem key={id} id={id}>{name}</SelectItem>)}
                    </Select>
                    <Select
                        aria-label="Status"
                        value={panel.state}
                        onChange={key => {
                            if (key == "open" || key == "merged" || key == "closed" || key == "all")
                                pullRequests.setState(key)
                        }}
                    >
                        {Object.entries(states).map(([id, name]) => <SelectItem key={id} id={id}>{name}</SelectItem>)}
                    </Select>
                </div>
                <p className="graph-summary" role="status">
                    <span>{summary(snapshot)}</span>
                    {provider && <span>{provider.owner}/{provider.name}</span>}
                </p>
                {panel.error && (
                    <div className="graph-message" role="alert">
                        <small>Pull requests unavailable</small>
                        <p>{panel.error}</p>
                        <Button variant="secondary" onPress={pullRequests.refresh}>Retry</Button>
                    </div>
                )}
                {!panel.error && listed?.length == 0 && (
                    <div className="graph-message">
                        <p>No pull requests match.</p>
                        <small>{authors[panel.author]} · {states[panel.state]}{panel.query.trim() ? ` · “${panel.query.trim()}”` : ""}</small>
                    </div>
                )}
                {!panel.error && listed != undefined && listed.length > 0 && (
                    <div className="pull-requests-list">
                        <GridList
                            aria-label="Pull requests"
                            className="pull-request-rows"
                            items={listed}
                            selectionMode="single"
                            selectionBehavior="replace"
                            onAction={key => {
                                let pullRequest = listed.find(candidate => candidate.number == key)
                                if (pullRequest)
                                    pullRequests.open(pullRequest)
                            }}
                        >
                            {pullRequest => <PullRequestRow pullRequest={pullRequest} pullRequests={pullRequests} openLink={openLink} />}
                        </GridList>
                        {panel.more && (
                            <Button variant="quiet" className="pull-requests-more" isDisabled={panel.loading} onPress={pullRequests.loadMore}>
                                {panel.loading ? "Reading…" : `Show more of ${panel.total}`}
                            </Button>
                        )}
                    </div>
                )}
            </aside>
            <ColumnDivider
                className="graph-divider"
                label="Resize Pull Requests"
                width={width}
                minimum={minimumPullRequestsWidth}
                maximum={row => row.clientWidth / 2}
                defaultWidth={defaultPullRequestsWidth}
                onResize={onResize}
            />
        </>
    )
}

function summary({ panel }: PullRequestsSnapshot) {
    if (!panel.pullRequests)
        return panel.error ? "Unavailable" : "Reading pull requests…"
    if (panel.loading)
        return "Reading pull requests…"
    return panel.total == 1 ? "1 pull request" : `${panel.total} pull requests`
}

function PullRequestRow({ pullRequest, pullRequests, openLink }: {
    pullRequest: PullRequestSummary
    pullRequests: PullRequests
    openLink(url: string): void
}) {
    let { number, title, author, headRef, updatedAt } = pullRequest
    return (
        <DenseRow
            id={number}
            textValue={`#${number} ${title}`}
            className="pull-request-row"
            menu={{
                label: `Actions for pull request #${number}`,
                items: () => (
                    <>
                        <MenuItem onAction={() => pullRequests.open(pullRequest)}>Open column</MenuItem>
                        <MenuItem onAction={() => openLink(pullRequest.url)}>Open on GitHub</MenuItem>
                        <MenuItem
                            onAction={() => void copyText(pullRequest.url)}
                        >
                            Copy link
                        </MenuItem>
                        <MenuItem
                            onAction={() => void copyText(headRef)}
                        >
                            Copy branch name
                        </MenuItem>
                    </>
                ),
            }}
        >
            {({ actions }) => (
                <div className="row-content pull-request-row-content">
                    <PullRequestStateIcon pullRequest={pullRequest} />
                    <span className="pull-request-row-copy">
                        <Hint text={title}>
                            <strong className="pull-request-row-title">{title}</strong>
                        </Hint>
                        <span className="pull-request-row-details">
                            <span>#{number}</span>
                            {author && <Author user={author} />}
                            <Hint text={headRef}>
                                <span className="pull-request-row-branch">{headRef}</span>
                            </Hint>
                        </span>
                    </span>
                    <CommitAge authoredAt={Date.parse(updatedAt) / 1000} verb="Updated" />
                    {actions}
                </div>
            )}
        </DenseRow>
    )
}

/** Someone on GitHub: their picture beside their login. */
export function Author({ user, strong }: { user: ProviderUser; strong?: boolean }) {
    return (
        <span className="pull-request-author">
            <Avatar aria-hidden url={user.avatarUrl} initials={loginInitial(user.login)} />
            {strong ? <strong>{user.login}</strong> : user.login}
        </span>
    )
}

/** What state a pull request is in, in a word: a draft is open, but says so instead. */
export function pullRequestStateName({ state, draft }: Pick<PullRequestSummary, "state" | "draft">) {
    return state == "open" && draft ? "Draft" : states[state]
}

/**
 * A pull request's state as an icon in GitHub's hue for it, named for assistive technology unless it is `decorative`,
 * as inside a control that names the pull request itself.
 */
export function PullRequestStateIcon({ pullRequest, decorative }: { pullRequest: Pick<PullRequestSummary, "state" | "draft">; decorative?: boolean }) {
    let { state, draft } = pullRequest
    let Icon = state == "merged" ? PullRequestMergedIcon : state == "closed" ? PullRequestClosedIcon : draft ? PullRequestDraftIcon : PullRequestIcon
    let tone = state == "open" && draft ? "draft" : state
    if (decorative)
        return <Icon className="pull-request-state" data-state={tone} />
    return <Icon className="pull-request-state" data-state={tone} role="img" aria-label={pullRequestStateName(pullRequest)} aria-hidden={false} />
}
