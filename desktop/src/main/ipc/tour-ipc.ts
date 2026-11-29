import type { TourOpenResult } from "@laneway/shared"
import { BrowserWindow, dialog, ipcMain } from "electron"
import type { OpenedTours } from "../tours"

/**
 * Opening a tour: the reader chooses its `tour.json`, and the renderer reads that tour's screenshots, and checks it
 * against its commits in a repository, by its ID.
 */
export function registerTourHandlers(tours: OpenedTours) {
    ipcMain.handle("tour:open", async (event): Promise<TourOpenResult> => {
        let selection = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender)!, {
            title: "Open tour",
            buttonLabel: "Open tour",
            filters: [{ name: "Laneway tour", extensions: ["json"] }],
            properties: ["openFile", "dontAddToRecent"],
        })
        if (selection.canceled || !selection.filePaths[0])
            return { ok: false, cancelled: true }
        return tours.open(selection.filePaths[0])
    })

    ipcMain.handle("tour:image", (_event, tourId: unknown, image: unknown) => tours.image(tourId, image))

    ipcMain.handle("tour:check", (_event, tourId: unknown, repositoryId: unknown) => tours.check(tourId, repositoryId))

    ipcMain.handle("tour:close", (_event, tourId: unknown) => tours.close(tourId))
}
