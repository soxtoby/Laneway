// Mounts two Markdown documents as one set of pictures, a small one and a large one; react-picture-lightbox-electron.test.ts
// reads the result.
import "../../src/renderer/ui/kit/theme.css"
import "../../src/renderer/ui/kit/utilities.css"
import "../../src/renderer/ui/theme.css"
import "../../src/renderer/app/page.css"
import "../../src/renderer/app/laneway.css"
import "../../src/renderer/ui/kit/Modal.css"
import "../../src/renderer/ui/kit/Dialog.css"
import "../../src/renderer/diffs/diff-view.css"
import { createRoot } from "react-dom/client"
import { MarkdownDocument, pictureSet } from "../../src/renderer/diffs/markdown-diff"

let sizes: Record<string, [number, number]> = { small: [120, 80], large: [2400, 1800] }

async function picture(url: string) {
    let [width, height] = sizes[new URL(url).pathname.slice(1)]!
    let canvas = new OffscreenCanvas(width, height)
    canvas.getContext("2d")!.fillRect(0, 0, width, height)
    return { ok: true as const, bytes: new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer()), mimeType: "image/png" }
}

// What the document's surroundings hear of what happens in the lightbox, as a column would.
let heard: string[] = []
let hear = (event: { type: string; target: EventTarget }) => {
    if (event.target instanceof Element && event.target.closest(".picture-lightbox-modal"))
        heard.push(event.type)
}

createRoot(document.getElementById("app")!).render(
    <div className="lightbox-fixture" {...pictureSet} onKeyDown={hear} onPointerDown={hear} onClick={hear} onWheel={hear} onContextMenu={hear}>
        <MarkdownDocument label="Description" source="![Small](https://example.test/small)" reader={{ readRemoteImage: picture, openLink: async () => {} }} />
        <MarkdownDocument label="Comment" source="![Large](https://example.test/large)" reader={{ readRemoteImage: picture, openLink: async () => {} }} />
    </div>,
)

let wait = (milliseconds: number) => new Promise(resolve => setTimeout(resolve, milliseconds))
async function until<T>(read: () => T | null | undefined | false, what: string) {
    for (let tries = 0; tries < 200; tries++) {
        let found = read()
        if (found)
            return found
        await wait(25)
    }
    throw new Error(`Timed out waiting for ${what}`)
}

/** A press with the mouse at a place in the window, as React Aria hears one. */
function pressAt(element: Element, x: number, y: number) {
    let options = { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", button: 0, clientX: x, clientY: y, width: 1, height: 1 }
    element.dispatchEvent(new PointerEvent("pointerdown", options))
    element.dispatchEvent(new PointerEvent("pointerup", options))
    element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, detail: 1, clientX: x, clientY: y }))
}

function shown() {
    let modal = document.querySelector(".picture-lightbox-modal")!
    let body = modal.querySelector(".picture-lightbox-body")!
    let zoom = modal.querySelector<HTMLButtonElement>(".picture-lightbox-zoom")!
    let box = (element: Element) => {
        let { x, y, width, height } = element.getBoundingClientRect()
        return [x, y, width, height].map(Math.round)
    }
    return {
        modal: box(modal),
        picture: box(modal.querySelector("img")!),
        zoom: body.getAttribute("data-zoom"),
        cursor: getComputedStyle(zoom).cursor,
        scroll: [body.scrollLeft, body.scrollTop].map(Math.round),
        steps: [...modal.querySelectorAll(".picture-lightbox-step")].map(box),
    }
}

async function open(label: string) {
    let button = await until(() => document.querySelector<HTMLElement>(`button[aria-label="Enlarge ${label}"]`), label)
    button.click()
    // Loaded, and past the modal's entering animation, which scales it.
    await until(() => document.querySelector<HTMLImageElement>(".picture-lightbox-modal img")?.naturalWidth, "the enlarged picture")
    await until(() => !document.querySelector(".picture-lightbox-modal")!.hasAttribute("data-entering"), "the lightbox to arrive")
    await wait(250)
}

async function close() {
    document.querySelector<HTMLElement>(".picture-lightbox-modal [aria-label='Close']")!.click()
    await until(() => !document.querySelector(".picture-lightbox-modal"), "the lightbox to close")
}

Object.assign(window, {
    async lightboxChecks() {
        let inline = await until(() => document.querySelector<HTMLElement>('button[aria-label="Enlarge Large"]'), "the pictures")
        let room = inline.closest(".markdown-diff")!.getBoundingClientRect().width
        let drawn = { button: inline.getBoundingClientRect().width, picture: inline.querySelector("img")!.getBoundingClientRect().width, room }

        await open("Small")
        let small = shown()
        await close()

        await open("Large")
        let fit = shown()
        // Pressed a quarter of the way across and down the fitted picture.
        let [x, y, width, height] = fit.picture as [number, number, number, number]
        let at = [x + width / 4, y + height / 4] as const
        pressAt(document.querySelector(".picture-lightbox-modal img")!, ...at)
        await wait(300)
        let actual = shown()
        pressAt(document.querySelector(".picture-lightbox-modal img")!, ...at)
        await wait(300)
        let again = shown()
        // The arrow keys go round the set's pictures, from every pixel of one to the next fitted.
        pressAt(document.querySelector(".picture-lightbox-modal img")!, ...at)
        await wait(300)
        let arrow = async (key: string) => {
            document.querySelector(".picture-lightbox")!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
            await wait(300)
            return { label: document.querySelector(".picture-lightbox")!.getAttribute("aria-label"), ...shown() }
        }
        let stepped = [await arrow("ArrowRight"), await arrow("ArrowRight"), await arrow("ArrowLeft")]
        await arrow("ArrowLeft")
        // The buttons at the window's sides do as the keys do.
        let press = async (label: string) => {
            document.querySelector<HTMLElement>(`.picture-lightbox [aria-label="${label}"]`)!.click()
            await wait(300)
            return document.querySelector(".picture-lightbox")!.getAttribute("aria-label")
        }
        let pressed = [await press("Next picture"), await press("Next picture"), await press("Previous picture")]
        let enlarged = document.querySelector(".picture-lightbox-modal img")!
        for (let key of ["ArrowDown", "n", "Delete"])
            enlarged.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
        enlarged.dispatchEvent(new WheelEvent("wheel", { deltaY: 100, bubbles: true, cancelable: true }))
        enlarged.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
        await close()

        return { window: [innerWidth, innerHeight], drawn, small, fit, at, actual, again, stepped, pressed, heard }
    },
})
