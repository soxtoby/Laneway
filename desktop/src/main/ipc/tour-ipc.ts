import { GenerateTourSchema, providerNames, type TourOpenResult, type TourProgress, TourSettingsSchema } from "@laneway/shared"
import { tourHost } from "@laneway/tour/publish"
import { app, BrowserWindow, dialog, ipcMain } from "electron"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { generateTour, resolveTourRange, UnfinishedTour } from "../generate-tour"
import type { OpenRepositories } from "../repositories"
import { TourCache } from "../tour-cache"
import type { OpenedTours } from "../tours"
import type { WorkspaceManager } from "../workspace-manager"

/**
 * Opening a tour: the reader chooses its `tour.json`, starting where they last chose one, and the renderer reads that
 * tour's screenshots, and checks it against its commits in a repository, by its ID.
 */
export function registerTourHandlers(
    tours: OpenedTours,
    workspace: Pick<WorkspaceManager, "tourOpenDefaultPath" | "rememberTourFolder">,
    repositories: OpenRepositories,
) {
    let cache = new TourCache(join(app.getPath("userData"), "tours"))
    // Generations under way, by the ID the renderer follows and cancels each by.
    let generations = new Map<string, AbortController>()
    ipcMain.handle("settings:tours", (_event, value: unknown) => repositories.setTourSettings(TourSettingsSchema.parse(value)))

    ipcMain.handle("tour:generate", async (event, repositoryId: string, value: unknown, generationId: unknown): Promise<TourOpenResult> => {
        let request = GenerateTourSchema.parse(value)
        if (typeof generationId != "string" || !generationId || generations.has(generationId))
            throw new Error("This tour generation can't be followed.")
        let repository = repositories.worktreeRepository(repositoryId)
        let range = "regenerate" in request
            ? tours.rangeOf(request.regenerate, repository.descriptor.commonDirectory)
            : await resolveTourRange(repository, request)
        let owner = BrowserWindow.fromWebContents(event.sender)
        let root = app.isPackaged ? process.resourcesPath : fileURLToPath(new URL("../../../", import.meta.url))
        let cancellation = new AbortController()
        let { signal } = cancellation
        generations.set(generationId, cancellation)
        let onTrace = (trace: string) => {
            if (!event.sender.isDestroyed())
                event.sender.send("tour:progress", { generationId, trace } satisfies TourProgress)
        }
        try {
            let result = await cache.open(range, "regenerate" in request, async () => {
                let ai = (await repositories.applicationSettings()).tours?.ai
                if (!ai || !request.provider)
                    return
                if (ai.provider != request.provider)
                    throw new Error("Check the provider in Settings → Tours.")
                // A saved tour opens without this: the renderer shows a generation's progress once it starts.
                onTrace("")
                let approve = async (title: string, input: unknown) => {
                    if (!owner || owner.isDestroyed())
                        return false
                    let { response } = await dialog.showMessageBox(owner, {
                        type: "question",
                        title: "Generate tour",
                        message: `${providerNames[ai.provider]} needs permission to generate the tour`,
                        detail: [title, JSON.stringify(input, null, 2)].filter(Boolean).join("\n"),
                        buttons: ["Deny", "Allow once"],
                        cancelId: 0,
                        defaultId: 0,
                    })
                    return response == 1
                }
                let tools = { skill: join(root, "skills/laneway-tour"), tool: fileURLToPath(new URL("./tour-tool.mjs", import.meta.url)) }
                return generateTour(repository, range, ai, tools, { approve, signal, onTrace })
            })
            return result ? tours.show(result.tour, result.images, range) : { ok: false, needsProvider: true }
        } catch (error) {
            if (signal.aborted)
                return { ok: false, cancelled: true }
            // Thrown, it would reach the renderer behind Electron's own words and without the agent's.
            return {
                ok: false,
                reason: error instanceof Error ? error.message : String(error),
                output: error instanceof UnfinishedTour ? error.answer : undefined,
            }
        } finally {
            generations.delete(generationId)
        }
    })

    ipcMain.handle("tour:cancel-generation", (_event, generationId: unknown) => {
        if (typeof generationId == "string")
            generations.get(generationId)?.abort()
    })

    ipcMain.handle("tour:publish", async (_event, tourId: unknown, expectedServer: unknown) => {
        let settings = await repositories.applicationSettings()
        let server = settings.tours?.server
        if (settings.error || server !== expectedServer)
            throw new Error("Check the server in Settings → Tours before publishing.")
        return tours.publish(tourId, server ?? tourHost)
    })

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
