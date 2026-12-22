import { type KeyboardEvent, type RefObject, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"
import { Button as AriaButton, type PressEvent } from "react-aria-components"
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon } from "../ui/icons"
import { Dialog } from "../ui/kit/Dialog"
import { Modal } from "../ui/kit/Modal"
import { Tooltip, TooltipTrigger } from "../ui/kit/Tooltip"

/**
 * The room the lightbox leaves on each side of itself in the window, as its stylesheet does: more to its left and right
 * where there are buttons to step through a set.
 */
let margin = 24
let steppedMargin = 64

/** Where a press was: how far across and down the picture, and where in the window. */
interface Pressed {
    across: number
    down: number
    x: number
    y: number
}

/**
 * Spread onto an element to make one set of the pictures in every document inside it, which the lightbox's arrow keys
 * step through. A document outside any such element is a set of its own.
 */
export let pictureSet = { "data-picture-set": "" }

/**
 * A picture on its own over the window, showing every pixel. One larger than the window is fitted to it instead, and
 * pressing it turns between that and every pixel, which scrolls, starting with the place pressed under the pointer.
 * The left and right arrow keys, and a button at each side of the window, show the picture before and after it in its
 * set, as the page draws them, going round at the ends. `opener` is the button in the page that opened it.
 */
export function PictureLightbox(
    { url, alt, opener, onClose }: { url: string; alt?: string; opener: RefObject<HTMLElement | null>; onClose(): void },
) {
    let [shown, setShown] = useState({ url, alt })
    let [natural, setNatural] = useState<{ width: number; height: number }>()
    let [actual, setActual] = useState(false)
    // The picture in the page that's shown, once the arrow keys have left the opener's.
    let reached = useRef<HTMLImageElement>(undefined)
    let [width, height] = useSyncExternalStore(watchWindow, windowSize).split(" ").map(Number) as [number, number]
    // The page says how many pictures the set has, which can grow as its pictures arrive.
    let stepped = useSyncExternalStore(unwatched, () => picturesWith(opener.current).length > 1)
    let fits = !natural || natural.width <= width - (stepped ? steppedMargin : margin) * 2 && natural.height <= height - margin * 2
    let body = useRef<HTMLDivElement>(null)
    let pressed = useRef<Pressed>(undefined)

    function turn(event: PressEvent) {
        let picture = event.target.getBoundingClientRect()
        pressed.current = { across: event.x / picture.width, down: event.y / picture.height, x: picture.left + event.x, y: picture.top + event.y }
        setActual(!actual)
    }

    useLayoutEffect(() => {
        let place = pressed.current
        let view = body.current
        pressed.current = undefined
        if (actual && place && natural && view) {
            let box = view.getBoundingClientRect()
            view.scrollTo(place.across * natural.width - (place.x - box.left), place.down * natural.height - (place.y - box.top))
        }
    }, [actual, natural])

    function step(by: number) {
        let from = reached.current ?? opener.current?.querySelector("img")
        let pictures = picturesWith(opener.current)
        // The page may have drawn its pictures again since, so the one shown is found by what it shows.
        let at = pictures.includes(from!) ? pictures.indexOf(from!) : pictures.findIndex(picture => picture.src == shown.url)
        let next = pictures[(Math.max(at, 0) + by + pictures.length) % pictures.length]
        if (!next || pictures.length < 2)
            return false
        // The picture's button stops taking presses when the next picture fits, and would take the keys' focus with it.
        if (document.activeElement?.classList.contains("picture-lightbox-zoom"))
            body.current?.closest<HTMLElement>("[role=dialog]")?.focus()
        reached.current = next
        setShown({ url: next.src, alt: next.alt })
        // The page has the picture's size already, so a large one is fitted as it arrives.
        setNatural(next.naturalWidth ? { width: next.naturalWidth, height: next.naturalHeight } : undefined)
        setActual(false)
        return true
    }

    let previous = () => void step(-1)
    let next = () => void step(1)

    // React passes what happens in the lightbox on to whatever drew the picture, though the lightbox is over the whole
    // window: a column would scroll, step, or act on a key meant for the picture. The lightbox keeps it all.
    let keep = (event: { stopPropagation(): void }) => event.stopPropagation()
    let keyed = (event: KeyboardEvent) => {
        event.stopPropagation()
        if ((event.key == "ArrowLeft" || event.key == "ArrowRight") && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
            // A picture with no other to go to keeps the keys, which scroll it.
            if (step(event.key == "ArrowLeft" ? -1 : 1))
                event.preventDefault()
        }
    }
    return (
        <span
            hidden
            onKeyDown={keyed}
            onKeyUp={keep}
            onPointerDown={keep}
            onPointerUp={keep}
            onMouseDown={keep}
            onClick={keep}
            onDoubleClick={keep}
            onContextMenu={keep}
            onWheel={keep}
        >
            <Modal
                isOpen
                isDismissable
                onOpenChange={open => open || onClose()}
                className={`react-aria-Modal picture-lightbox-modal${stepped ? " stepped" : ""}`}
            >
                <Dialog className="react-aria-Dialog picture-lightbox" aria-label={shown.alt ? `${shown.alt} enlarged` : "Picture enlarged"}>
                    <div ref={body} className="picture-lightbox-body" data-zoom={fits ? undefined : actual ? "actual" : "fit"}>
                        <AriaButton className="picture-lightbox-zoom" aria-label={actual ? "Fit to window" : "Actual size"} isDisabled={fits} onPress={turn}>
                            <img
                                src={shown.url}
                                alt={shown.alt}
                                onLoad={event => setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
                            />
                        </AriaButton>
                    </div>
                    <TooltipTrigger>
                        <AriaButton className="icon-button small picture-lightbox-close" aria-label="Close" slot="close">
                            <CloseIcon />
                        </AriaButton>
                        <Tooltip>Close</Tooltip>
                    </TooltipTrigger>
                    {stepped && (
                        <>
                            <TooltipTrigger>
                                <AriaButton className="icon-button picture-lightbox-step" data-side="previous" aria-label="Previous picture" onPress={previous}>
                                    <ChevronLeftIcon />
                                </AriaButton>
                                <Tooltip>Previous picture</Tooltip>
                            </TooltipTrigger>
                            <TooltipTrigger>
                                <AriaButton className="icon-button picture-lightbox-step" data-side="next" aria-label="Next picture" onPress={next}>
                                    <ChevronRightIcon />
                                </AriaButton>
                                <Tooltip>Next picture</Tooltip>
                            </TooltipTrigger>
                        </>
                    )}
                </Dialog>
            </Modal>
        </span>
    )
}

/** The pictures the lightbox steps through from one the page drew, in the page's order. */
function picturesWith(opener: Element | null) {
    let set = opener?.closest("[data-picture-set]") ?? opener?.closest(".markdown-diff")
    return set ? [...set.querySelectorAll<HTMLImageElement>(".markdown-picture-button img")] : []
}

function unwatched() {
    return () => {}
}

function watchWindow(changed: () => void) {
    window.addEventListener("resize", changed)
    return () => window.removeEventListener("resize", changed)
}

function windowSize() {
    return `${window.innerWidth} ${window.innerHeight}`
}
