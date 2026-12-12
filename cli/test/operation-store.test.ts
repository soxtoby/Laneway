import { expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { sealOperation } from "../src/operations/operation-record"
import { OperationStore } from "../src/operations/operation-store"

test("history checkpoints keep the most recent reversal, validate the tail and reject edits to old entries", async () => {
    let root = await mkdtemp(join(tmpdir(), "laneway-history-"))
    try {
        let directory = join(root, "laneway")
        await mkdir(directory)
        let file = join(directory, "history.jsonl")
        let entry = (i: number) =>
            sealOperation({
                id: String(i),
                kind: "local.stage",
                summary: "stage",
                timestamp: new Date().toISOString(),
                gitCommonDirectory: root,
                affectedRefs: [],
                affectedWorktrees: [],
                expectedGitLockfiles: [],
                refChanges: [],
                worktreeChanges: [],
            })
        let events = Array.from({ length: 31 }, (_, i) => ({ schemaVersion: 1, type: "operation", executionId: String(i), operation: entry(i) }))
        let undo = {
            schemaVersion: 1,
            type: "transition",
            action: "undo",
            operationId: "30",
            executionId: "undo",
            timestamp: "",
            operation: sealOperation({ ...entry(30), summary: "reversed" }),
        }
        await writeFile(file, [...events, undo].map(event => JSON.stringify(event)).join("\n") + "\n")
        let store = new OperationStore(root)
        expect((await store.readHistory()).position).toBe(30)
        expect(await Bun.file(join(directory, "history-checkpoint.json")).exists()).toBe(true)
        let reopened = new OperationStore(root)
        expect((await reopened.readHistory()).operations[30]?.summary).toBe("reversed")
        await reopened.appendHistory({ type: "operation", schemaVersion: 1, operation: entry(31), executionId: "31" })
        expect((await reopened.readHistory()).operations.map(op => op.id).slice(-2)).toEqual(["29", "31"])
        let valid = await readFile(file, "utf8")
        await reopened.appendHistory({ type: "operation", schemaVersion: 1, operation: entry(30), executionId: "32" })
        await expect(reopened.readHistory()).rejects.toThrow("duplicate Laneway Operation")
        await writeFile(file, valid.replace('"summary":"stage"', '"summary":"other"'))
        await expect(new OperationStore(root).readHistory()).rejects.toThrow("integrity")
    } finally {
        await rm(root, { recursive: true, force: true })
    }
})
