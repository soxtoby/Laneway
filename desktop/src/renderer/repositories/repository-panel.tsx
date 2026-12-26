import type { OpenRepository } from "@laneway/shared"
import clsx from "clsx"
import { type KeyboardEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react"
import { Button as AriaButton, type ButtonProps, DropIndicator, GridList, useDragAndDrop } from "react-aria-components"
import { Hint } from "../ui/controls"
import { DenseRow } from "../ui/dense-row"
import { AddIcon, CollapsePanelIcon, ExpandPanelIcon, MoonIcon } from "../ui/icons"
import { GripVertical } from "../ui/kit/icons"
import { MenuItem } from "../ui/kit/Menu"
import { Tooltip, TooltipTrigger } from "../ui/kit/Tooltip"
import { automaticIcon, repositoryName } from "./repositories"
import type { RepositoryChangesSnapshot, RepositoryChangesState } from "./repository-changes"
import type { IconImageApi } from "./repository-icon-images"
import { RepositoryTile } from "./repository-tile"

interface RepositoryPanelProps {
    repositories: OpenRepository[]
    activeId?: string
    /** Each repository's Working Changes; a repository not yet checked is absent. */
    changes: RepositoryChangesSnapshot
    snoozed: ReadonlySet<string>
    onSnooze(ids: string[]): void
    onWake(id: string): void
    api: IconImageApi
    /** Opening or adding a repository is under way, so choosing another waits. */
    busy: boolean
    onSelect(id: string): void
    /** Receives every open repository's id in the new order. */
    onReorder(ids: string[]): void
    onCustomize(id: string): void
    onClose(id: string): void
    onAdd(): void
}

/**
 * Open repositories in a side panel that stays dark in both appearances, reordered by drag, keyboard
 * drag, or Ctrl+Shift+< and >. It starts collapsed to its tiles.
 */
export function RepositoryPanel(props: RepositoryPanelProps) {
    let [collapsed, setCollapsed] = useState(true)
    let { repositories, activeId, snoozed } = props
    let hidden = repositories.filter(repository => snoozed.has(repository.id) && repository.id != activeId)
    let visible = repositories.filter(repository => !snoozed.has(repository.id) || repository.id == activeId)
    // Reordering one list leaves every repository in the other list in its original slot.
    function reorder(ids: string[]) {
        let moved = new Set(ids)
        let index = 0
        props.onReorder(repositories.map(({ id }) => moved.has(id) ? ids[index++]! : id))
    }
    // Rows keep one height either way, so each tile stays where it was as the panel's width animates.
    return (
        <aside className={collapsed ? "repository-panel collapsed" : "repository-panel"} aria-label="Open repositories">
            <RepositoryList {...props} repositories={visible} collapsed={collapsed} onReorder={reorder} />
            {hidden.length > 0 && <SnoozedRepositories key={activeId} {...props} repositories={hidden} collapsed={collapsed} onReorder={reorder} />}
            <div className="panel-footer">
                <PanelAction label="Add repository" isDisabled={props.busy} onPress={props.onAdd} labelled={!collapsed}>
                    <AddIcon />
                </PanelAction>
                <PanelAction
                    label={collapsed ? "Expand repository sidebar" : "Collapse repository sidebar"}
                    aria-expanded={!collapsed}
                    onPress={() => setCollapsed(!collapsed)}
                >
                    {collapsed ? <ExpandPanelIcon /> : <CollapsePanelIcon />}
                </PanelAction>
            </div>
        </aside>
    )
}

/**
 * A footer action whose icon sits where a collapsed panel centres it, with its label beside it once the panel
 * opens; an unlabelled one has a tooltip instead.
 */
function PanelAction({ label, labelled, children, ...props }: Pick<ButtonProps, "onPress" | "isDisabled" | "aria-expanded"> & {
    label: string
    labelled?: boolean
    children: ReactNode
}) {
    let button = (
        <AriaButton {...props} className="panel-action" aria-label={labelled ? undefined : label}>
            {children}
            {labelled && <span className="panel-action-label">{label}</span>}
        </AriaButton>
    )
    return labelled ? button : (
        <TooltipTrigger>
            {button}
            <Tooltip placement="end">{label}</Tooltip>
        </TooltipTrigger>
    )
}

interface RepositoryListProps extends RepositoryPanelProps {
    collapsed: boolean
    grouped?: boolean
}

function SnoozedRepositories(props: RepositoryListProps) {
    let [expanded, setExpanded] = useState(false)
    let count = props.repositories.length
    let label = `${expanded ? "Hide" : "Show"} ${count} snoozed ${count == 1 ? "repository" : "repositories"}`
    return (
        <>
            <TooltipTrigger>
                <AriaButton className="panel-action snoozed-toggle" aria-label={label} aria-expanded={expanded} onPress={() => setExpanded(!expanded)}>
                    <MoonIcon />
                    {!props.collapsed && <span>Snoozed</span>}
                    <span className="snoozed-count">{props.collapsed && count > 99 ? "99+" : count}</span>
                </AriaButton>
                <Tooltip placement="end">{label}</Tooltip>
            </TooltipTrigger>
            {expanded && <RepositoryList {...props} grouped />}
        </>
    )
}

function RepositoryList(props: RepositoryListProps) {
    let { repositories, activeId, changes, api, busy, onSelect, onReorder, collapsed, grouped, snoozed } = props
    let list = useRef<HTMLDivElement>(null)
    // A repository opened from the Lens or the snoozed list may be far down the rail.
    useLayoutEffect(() => {
        list.current?.querySelector(".repository-row.active")?.scrollIntoView({ block: "nearest" })
    }, [activeId])
    let ids = repositories.map(repository => repository.id)
    let { dragAndDropHooks } = useDragAndDrop({
        getItems: keys => [...keys].map(key => ({ "text/plain": repositoryName(repositories.find(repository => repository.id == key)!) })),
        onReorder(event) {
            let moving = ids.filter(id => event.keys.has(id))
            let order = ids.filter(id => !event.keys.has(id))
            order.splice(order.indexOf(String(event.target.key)) + (event.target.dropPosition == "after" ? 1 : 0), 0, ...moving)
            onReorder(order)
        },
        renderDropIndicator: target => (
            <DropIndicator target={target} className="drop-slot">
                {({ isDropTarget }) => <div className="drop-line" data-drop-target={isDropTarget || undefined} />}
            </DropIndicator>
        ),
    })

    // Ctrl+Shift+< and > move the focused repository without dragging, as the current rail does.
    let moveFocused = (event: KeyboardEvent) => {
        if (!event.ctrlKey || !event.shiftKey || (event.key != "<" && event.key != ">"))
            return
        let rows = [...list.current?.querySelectorAll(":scope > [role=row]") ?? []]
        let from = rows.findIndex(row => row.contains(document.activeElement))
        let to = from + (event.key == "<" ? -1 : 1)
        if (from < 0 || to < 0 || to >= ids.length)
            return
        event.preventDefault()
        let order = [...ids]
        order.splice(to, 0, ...order.splice(from, 1))
        onReorder(order)
    }

    return (
        <div className={clsx("repository-list-area", grouped && "snoozed-list")} onKeyDown={moveFocused}>
            <GridList
                ref={list}
                aria-label={grouped ? "Snoozed repositories" : "Open repositories"}
                className="repository-list"
                dragAndDropHooks={dragAndDropHooks}
                onAction={key => busy || onSelect(String(key))}
            >
                {repositories.map(repository => {
                    let name = repositoryName(repository)
                    let isActive = repository.id == activeId
                    let asleep = snoozed.has(repository.id)
                    let path = repository.status == "available" ? repository.info.selectedWorktree : "Unavailable"
                    let working = changes[repository.id]
                    let summary = changesSummary(working)
                    return (
                        <DenseRow
                            key={repository.id}
                            id={repository.id}
                            textValue={name}
                            className={clsx("repository-row", isActive && "active", collapsed && "collapsed")}
                            menu={{
                                label: `Actions for ${name}`,
                                items: () => <RepositoryMenuItems {...props} id={repository.id} />,
                            }}
                        >
                            {({ isFocusVisibleWithin, actions }) => (
                                <Hint text={[collapsed && name, path, asleep && "Snoozed", summary].filter(Boolean).join("\n")} placement="end">
                                    <div className="repository-content">
                                        <AriaButton slot="drag" className="drag-handle" data-visible={isFocusVisibleWithin || undefined}>
                                            <GripVertical />
                                        </AriaButton>
                                        <span className="repository-tile">
                                            <RepositoryTile
                                                icon={repository.icon ?? automaticIcon(repository)}
                                                name={name}
                                                api={api}
                                                isActive={isActive}
                                                isMissing={repository.status != "available"}
                                            />
                                            {asleep && (
                                                <span className="snoozed-badge" role="img" aria-label="Snoozed">
                                                    <MoonIcon />
                                                </span>
                                            )}
                                            {summary && (
                                                <span className="changes-badge" data-unseen={working?.unseen || undefined} role="img" aria-label={summary} />
                                            )}
                                        </span>
                                        {!collapsed && (
                                            <>
                                                <span className="repository-copy">
                                                    <span className="repository-name">{name}</span>
                                                    <span className="repository-path">{path}</span>
                                                </span>
                                                {actions}
                                            </>
                                        )}
                                    </div>
                                </Hint>
                            )}
                        </DenseRow>
                    )
                })}
            </GridList>
        </div>
    )
}

function RepositoryMenuItems({ id, repositories, snoozed, onSnooze, onWake, onCustomize, onClose }: RepositoryListProps & { id: string }) {
    let others = repositories.map(repository => repository.id).filter(other => other != id && !snoozed.has(other))
    return (
        <>
            <MenuItem onAction={() => onCustomize(id)}>Customize…</MenuItem>
            {snoozed.has(id)
                ? <MenuItem onAction={() => onWake(id)}>Wake repository</MenuItem>
                : <MenuItem onAction={() => onSnooze([id])}>Snooze repository</MenuItem>}
            {others.length > 0 && <MenuItem onAction={() => onSnooze(others)}>Snooze other repositories</MenuItem>}
            <MenuItem onAction={() => onClose(id)}>Close repository</MenuItem>
        </>
    )
}

/** What a repository's row says about its Working Changes, when it has any. */
function changesSummary(working?: RepositoryChangesState) {
    if (!working?.count)
        return undefined
    let summary = `Working Changes in ${working.count} ${working.count == 1 ? "worktree" : "worktrees"}`
    return working.unseen ? `${summary}, changed since you last looked` : summary
}
