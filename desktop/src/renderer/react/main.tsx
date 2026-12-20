// The kit's variables and utilities load once, before its components and Laneway's theme over them.
import "../ui/kit/theme.css"
import "../ui/kit/utilities.css"
import "../ui/theme.css"
import "./page.css"

// The kit's components each import their own stylesheet, so the bundle would take them in whatever order modules
// happen to import the components. Naming them here first keeps one order in the cascade.
import "../ui/kit/Button.css"
import "../ui/kit/ToggleButton.css"
import "../ui/kit/Tooltip.css"
import "../ui/kit/Content.css"
import "../ui/kit/Popover.css"
import "../ui/kit/Menu.css"
import "../ui/kit/Dialog.css"
import "../ui/kit/Form.css"
import "../ui/kit/Modal.css"
import "../ui/kit/TextField.css"
import "../ui/kit/SearchField.css"
import "../ui/kit/Checkbox.css"
import "../ui/kit/ListBox.css"
import "../ui/kit/Select.css"
import "../ui/kit/Toast.css"
import "../ui/kit/Disclosure.css"
import "../ui/kit/ProgressBar.css"
import "../ui/kit/SegmentedControl.css"
import "../ui/kit/Tabs.css"

import { createRoot } from "react-dom/client"
import { App } from "./app"
import { createAppController } from "./app-controller"

let root = document.querySelector<HTMLDivElement>("#app")
if (!root)
    throw new Error("Laneway root element was not found.")

let controller = createAppController(window.laneway)
void controller.start()
createRoot(root).render(<App api={window.laneway} controller={controller} />)
