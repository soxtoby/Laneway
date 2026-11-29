import type { TourOpenResult } from "@laneway/shared"
import { BrowserWindow, dialog, ipcMain } from "electron"
import { dirname } from "node:path"
import type { OpenedTours } from "../tours"
import type { WorkspaceManager } from "../workspace-manager"

/**
 * Opening a tour: the reader chooses its `tour.json`, starting where they last chose one, and the renderer reads that
 * tour's screenshots, and checks it against its commits in a repository, by its ID.
 */
export function registerTourHandlers(tours: OpenedTours, workspace: Pick<WorkspaceManager, "tourOpenDefaultPath" | "rememberTourFolder">) {
    ipcMain.handle("tour:open", async (event): Promise<TourOpenResult> => {
        let selection = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender)!, {
            title: "Open tour",
            defaultPath: await workspace.tourOpenDefaultPath(),
            buttonLabel: "Open tour",
            filters: [{ name: "Laneway tour", extensions: ["json"] }],
            properties: ["openFile", "dontAddToRecent"],
        })
        let chosen = selection.filePaths[0]
        if (selection.canceled || !chosen)
            return { ok: false, cancelled: true }
        // A failed save only forgets the folder.
        await workspace.rememberTourFolder(dirname(chosen)).catch(() => {})
        return tours.open(chosen)
    })

    ipcMain.handle("tour:image", (_event, tourId: unknown, image: unknown) => tours.image(tourId, image))

    ipcMain.handle("tour:check", (_event, tourId: unknown, repositoryId: unknown) => tours.check(tourId, repositoryId))

    ipcMain.handle("tour:close", (_event, tourId: unknown) => tours.close(tourId))
}
