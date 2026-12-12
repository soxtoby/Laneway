import { MoreMenu } from "@laneway/ui/controls"
import clsx from "clsx"
import { type ComponentProps, createContext, memo, type MouseEvent, type ReactNode, useContext, useRef } from "react"
import { GridListItem, type GridListItemProps, type GridListItemRenderProps, TreeItem, TreeItemContent, type TreeItemProps } from "react-aria-components"
import { useContextMenu } from "./context-menu"

/** A row's actions: its context menu and its hover menu button show the same items. */
export interface RowMenu {
    label: string
    items(): ReactNode
}

interface DenseRowProps extends Omit<GridListItemProps, "children" | "className" | "onContextMenu"> {
    textValue: string
    className?: string
    menu?: RowMenu
    /** Draws the row; `actions` is its hover menu button, placed where the row wants it. */
    children(state: GridListItemRenderProps & { actions: ReactNode }): ReactNode
}

/**
 * A row of one of Laneway's dense lists, which are React Aria GridLists. Right-click opens the row's
 * menu at the pointer; Shift+F10 or the context menu key opens it under the row.
 */
export function DenseRow({ className, menu, children, ...props }: DenseRowProps) {
    let { row, openMenu, actions } = useRowMenu(menu)
    return (
        <GridListItem {...props} ref={row} className={clsx("dense-row", className)} onContextMenu={menu && openMenu}>
            {state => children({ ...state, actions: actions(state) })}
        </GridListItem>
    )
}

interface DenseTreeItemProps extends Omit<TreeItemProps, "children" | "className" | "onContextMenu"> {
    textValue: string
    className?: string
    menu?: RowMenu
    /** Draws the row itself; `actions` is its hover menu button. */
    content(state: { isExpanded: boolean; actions: ReactNode }): ReactNode
    /** The rows nested under this one. */
    children?: ReactNode
}

/** A row of a dense tree, such as a folder or file in a file list, with the same menus as `DenseRow`. */
export function DenseTreeItem({ className, menu, content, children, ...props }: DenseTreeItemProps) {
    let { row, openMenu, actions } = useRowMenu(menu)
    return (
        <TreeItem {...props} ref={row} className={clsx("dense-row", className)} onContextMenu={menu && openMenu} render={renderTreeRow}>
            <TreeItemContent>
                {state => <TreeContent content={content} actions={actions} expanded={state.isExpanded} focused={state.isFocusVisibleWithin} />}
            </TreeItemContent>
            {children}
        </TreeItem>
    )
}

// React Aria gives every drawn row new state when focus moves. Only the rows whose controls change need to draw again.
const TreeContent = memo(function TreeContent({ content, actions, expanded, focused }: {
    content: DenseTreeItemProps["content"]
    actions: ReturnType<typeof useRowMenu>["actions"]
    expanded: boolean
    focused: boolean
}) {
    return content({ isExpanded: expanded, actions: actions({ isHovered: false, isFocusVisibleWithin: focused }) })
})

// Only the rows the virtualizer draws need to know the selection. Putting it on TreeItem itself would rebuild
// the whole collection on every click.
export const TreeRowChosen = createContext<(key: string) => boolean>(() => false)

const renderTreeRow: NonNullable<TreeItemProps["render"]> = (props, state) => <TreeRow {...props} rowKey={String(state.id)} />

function TreeRow({ rowKey, ...props }: ComponentProps<"div"> & { rowKey: string }) {
    let chosen = useContext(TreeRowChosen)
    // Let CSS handle hover without a render, but keep pointer entry during a press so dragging back onto the row works.
    return (
        <div
            {...props}
            data-chosen={chosen(rowKey) || undefined}
            onPointerEnter={event => {
                if (event.buttons)
                    props.onPointerEnter?.(event)
            }}
        />
    )
}

/**
 * A row's context menu: `openMenu` handles the row's `contextmenu` event, and `actions` draws its hover menu
 * button from whether the row is hovered or holds keyboard focus.
 */
export function useRowMenu<T extends HTMLElement = HTMLDivElement>(menu?: RowMenu) {
    let row = useRef<T>(null)
    let openContextMenu = useContextMenu()

    let openMenu = (event: MouseEvent<T>) => {
        // Right-clicks inside the row's hover menu reach here through React's portal bubbling.
        if (!menu || !row.current?.contains(event.target as Node))
            return
        event.preventDefault()
        // A nested row's menu is its own, not its parent's.
        event.stopPropagation()
        let keyboard = event.button != 2
        // A right-click doesn't focus the row, and the menu returns focus to wherever it was.
        if (!row.current.contains(document.activeElement))
            row.current.focus({ preventScroll: true })
        let rect = row.current.getBoundingClientRect()
        let point = keyboard ? new DOMRect(rect.left, rect.bottom, 0, 0) : new DOMRect(event.clientX, event.clientY, 0, 0)
        openContextMenu({ target: row, point, keyboard, ...menu })
    }

    let actions = (state: { isHovered: boolean; isFocusVisibleWithin: boolean }) =>
        menu && (
            <span className="row-actions" data-visible={state.isHovered || state.isFocusVisibleWithin || undefined}>
                <MoreMenu label={menu.label}>{menu.items()}</MoreMenu>
            </span>
        )

    return { row, openMenu, actions }
}
