import type { PointerEvent } from "react"

// What a press acts on rather than selecting from.
let controls = "a[href], button, input, select, textarea, summary, [contenteditable], [role=button]"

/**
 * An `onPointerDown` that keeps a selection made with the pointer within the element it's on, as a shadow root keeps
 * one within it: the element captures the pointer, so the browser extends the selection only to places in the element.
 * A press on a control inside isn't captured, since a captured press clicks the element rather than the control.
 */
export function holdSelection(event: PointerEvent<Element>) {
    let element = event.currentTarget
    let control = event.target instanceof Element ? event.target.closest(controls) : null
    if (event.button == 0 && !(control && element.contains(control)))
        element.setPointerCapture(event.pointerId)
}
