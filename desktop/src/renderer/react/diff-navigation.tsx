import { createDiffNavigation } from "@laneway/diff-view/diff-navigation"
import { DiffScopeContext } from "@laneway/diff-view/diff-panel"
import { focusedDiffSide } from "@laneway/diff-view/diff-renderer"
import { isImagePath } from "@laneway/diff-view/image-files"
import { isMarkdownPath } from "@laneway/diff-view/markdown-files"
import { IconButton } from "@laneway/ui/controls"
import { ChevronDownIcon, CloseIcon } from "@laneway/ui/icons"
import { Button } from "@laneway/ui/kit/Button"
import { TextField } from "@laneway/ui/kit/TextField"
import { type KeyboardEvent, type RefObject, useContext, useEffect, useMemo, useRef, useSyncExternalStore } from "react"
import { type ColumnInspection, type DiffColumnView, diffKey, type Inspection } from "./inspection"

/** The column owns keyboard focus; the shared diff navigation owns its query, matches, and pending reads. */
export function useDiffColumnNavigation(
    view: DiffColumnView,
    paths: string[],
    inspected: ColumnInspection | undefined,
    inspection: Inspection,
    scroller: RefObject<HTMLDivElement | null>,
    stopAiming: () => void,
) {
    let { layout } = useContext(DiffScopeContext)
    let input = useRef<HTMLInputElement>(null)
    let { id, ownerId, group } = view
    let navigation = useMemo(() =>
        createDiffNavigation(
            (path, more) => inspection.readDiff(ownerId, diffKey(group, path), more),
            target => {
                stopAiming()
                inspection.foldDiffs(id, [target.path], false)
                if (isMarkdownPath(target.path))
                    inspection.setMarkdownView(ownerId, diffKey(group, target.path), "source")
                inspection.scrolledTo(id, target.path)
            },
        ), [id, ownerId, group, inspection, stopAiming])
    let state = useSyncExternalStore(navigation.subscribe, navigation.snapshot)
    useEffect(() => {
        navigation.update(
            paths.filter(path => !isImagePath(path)).map(path => {
                let diff = inspected?.diffs[diffKey(group, path)]
                return { path, page: diff?.page, loading: diff?.loading ?? true, error: diff?.error }
            }),
        )
    }, [navigation, paths, inspected, group])
    useEffect(() => () => navigation.close(), [navigation])
    useEffect(() => {
        if (state.mode) {
            input.current?.focus()
            input.current?.select()
        }
    }, [state.mode])

    let current = () => {
        let active = document.activeElement
        let file = active?.closest<HTMLElement>("[data-diff-path]")
        let path = file?.dataset.diffPath ?? inspected?.diffColumn?.shown ?? view.focus?.path ?? paths[0]
        let side = layout == "split" && active?.matches(".pierre-diff") ? focusedDiffSide(active) ?? "additions" : "additions"
        return path ? { path, side } : undefined
    }
    let open = (mode: "find" | "line") => {
        let location = state.mode && document.activeElement?.closest(".diff-navigation") ? state.target ?? state.current : current()
        if (location && layout == "unified")
            location = { ...location, side: "additions" }
        navigation.open(mode, location)
        input.current?.focus()
        input.current?.select()
    }
    let close = () => {
        let path = state.target?.path ?? state.current?.path
        navigation.close()
        let file = [...scroller.current?.querySelectorAll<HTMLElement>("[data-diff-path]") ?? []].find(file => file.dataset.diffPath == path)
        let target = file?.querySelector<HTMLElement>(".pierre-diff") ?? file?.querySelector<HTMLElement>(".diff-file-toggle")
            ?? scroller.current?.closest<HTMLElement>(".diff-column")
        target?.focus({ preventScroll: true })
    }
    let keyDown = (event: KeyboardEvent) => {
        if (event.defaultPrevented || event.altKey || event.nativeEvent.isComposing)
            return
        let modifier = event.ctrlKey || event.metaKey
        let key = event.key.toLowerCase()
        let find = modifier && !event.shiftKey && key == "f"
        let line = modifier && !event.shiftKey && key == "g"
        let step = event.key == "F3" && !modifier || state.mode == "find" && event.key == "Enter" && !modifier && event.target == input.current
        let escape = event.key == "Escape" && !!state.mode
        if (!find && !line && !step && !escape)
            return
        event.preventDefault()
        event.stopPropagation()
        if (find || line)
            open(find ? "find" : "line")
        else if (escape)
            close()
        else if (!state.query)
            open("find")
        else
            navigation.next(event.shiftKey ? -1 : 1)
    }
    let bar = state.mode && (
        <form
            className="diff-navigation"
            aria-label={state.mode == "find" ? "Find in diffs" : "Go to line"}
            onSubmit={event => {
                event.preventDefault()
                if (state.mode == "line")
                    navigation.go()
            }}
        >
            <div className="diff-navigation-controls">
                <TextField
                    inputRef={input}
                    aria-label={state.mode == "find" ? "Find in diffs" : "Line number"}
                    placeholder={state.mode == "find" ? "Find in diffs" : "Line number"}
                    value={state.mode == "find" ? state.query : state.line}
                    onChange={state.mode == "find" ? navigation.search : navigation.setLine}
                />
                {state.mode == "find"
                    ? (
                        <>
                            <span role="status" className="diff-match-count">
                                {state.loading ? "Searching…" : state.query ? `${state.index + 1} of ${state.matches.length}` : ""}
                            </span>
                            <IconButton
                                label="Previous match (Shift+F3)"
                                isDisabled={!state.matches.length || state.loading}
                                onPress={() => navigation.next(-1)}
                            >
                                <ChevronDownIcon className="diff-previous-match" />
                            </IconButton>
                            <IconButton label="Next match (F3)" isDisabled={!state.matches.length || state.loading} onPress={() => navigation.next(1)}>
                                <ChevronDownIcon />
                            </IconButton>
                        </>
                    )
                    : <Button type="submit" isDisabled={state.loading}>Go</Button>}
                <IconButton label="Close navigation (Escape)" onPress={close}>
                    <CloseIcon />
                </IconButton>
            </div>
            {state.mode == "line" && (
                <span className="diff-navigation-location">
                    {state.current?.path} · {state.current?.side == "deletions" ? "Old" : "New"} line{state.loading ? " · Reading diff…" : ""}
                </span>
            )}
            {state.error && <span role="alert">{state.error}</span>}
        </form>
    )
    return { navigation, bar, keyDown, open }
}
