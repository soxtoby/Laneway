import { isGeneratedFile } from "@laneway/shared"
import { StringDecoder } from "node:string_decoder"
import { commandFailure, runGitProcess } from "./git-process"
import type { RepositoryGit } from "./index"
import { parseFileChanges } from "./related-files"

/** Keep the file inventory independent of the patch so omitted files are still visible. */
export async function readCommitDiff(repository: RepositoryGit, cwd: string, base: string, tree: string, budget: number) {
    let args = ["-c", "diff.relative=false", "diff", "--no-ext-diff", "--no-textconv", "--no-color", "--submodule=short"]
    let range = [base, tree, "--"]
    let names = await repository.command(cwd, [...args, "--name-status", "-z", ...range])
    let files = parseFileChanges(names.toString()).map(file => ({ ...file, generated: isGeneratedFile(file.path) }))
    if (!files.length)
        return undefined

    // Git emits patches in name-status order. A change of file type has a deletion and an addition.
    let generated = files.flatMap(file => file.status == "T" ? [file.generated, file.generated] : [file.generated])
    let collector = collectPatches(generated, budget)
    let result = await runGitProcess({ installation: repository.descriptor.git, cwd, args: [...args, "--patch", ...range], onOutput: collector.write })
    if (result.exitCode)
        throw commandFailure(result, "Could not read the commit patch.")

    let summary: string[] = []
    let remaining = 8192
    for (let file of files.sort((a, b) => Number(a.generated) - Number(b.generated))) {
        let entry = file.status + " " + (file.previousPath ? file.previousPath + " -> " : "") + file.path
        remaining -= Buffer.byteLength(entry) + 1
        if (remaining < 0) {
            summary.push(`[truncated: ${files.length - summary.length} more files]`)
            break
        }
        summary.push(entry)
    }
    return { files: summary, ...collector.finish() }
}

interface Patch {
    generated: boolean
    bytes: Buffer
    truncated: boolean
}

// Complete short patches first. Split what's left evenly among longer ones, with tool output last.
function fit(patches: Patch[], budget: number) {
    let remaining = budget
    for (let generated of [false, true]) {
        let group = patches.filter(patch => patch.generated == generated).sort((a, b) => a.bytes.length - b.bytes.length)
        for (let [i, patch] of group.entries()) {
            // When thousands of files compete for space, keep useful excerpts instead of only diff headers.
            let share = Math.min(remaining, Math.max(512, Math.floor(remaining / (group.length - i))))
            if (patch.bytes.length > share) {
                patch.bytes = Buffer.from(patch.bytes.subarray(0, share))
                patch.truncated = true
            }
            remaining -= patch.bytes.length
        }
    }
    return budget - remaining
}

// Retain bounded prefixes even for a huge single line. Headers can straddle stdout chunks.
function collectPatches(generated: boolean[], budget: number) {
    let boundary = Buffer.from("\ndiff --git ")
    let pending = Buffer.alloc(0)
    let parts: Buffer[] = []
    let size = 0, retained = 0
    let patches: Patch[] = []

    function append(bytes: Buffer) {
        if (size < budget)
            parts.push(bytes.subarray(0, budget - size))
        size += bytes.length
    }

    function endFile() {
        let bytes = Buffer.concat(parts)
        patches.push({ bytes, generated: generated[patches.length] ?? false, truncated: size > budget })
        retained += bytes.length
        if (retained > budget * 2)
            retained = fit(patches, budget)
        parts = []
        size = 0
    }

    return {
        write(chunk: Buffer) {
            let data = Buffer.concat([pending, chunk])
            let start = 0
            for (let index = data.indexOf(boundary); index >= 0; index = data.indexOf(boundary, start)) {
                append(data.subarray(start, index + 1))
                endFile()
                start = index + 1
            }
            let end = Math.max(start, data.length - boundary.length + 1)
            append(data.subarray(start, end))
            pending = Buffer.from(data.subarray(end))
        },
        finish() {
            append(pending)
            endFile()
            fit(patches, budget)
            let diff = patches.map(patch => {
                if (!patch.truncated)
                    return patch.bytes.toString()
                if (patch.bytes.length < 128)
                    return ""
                let marker = "\n[truncated]\n"
                return new StringDecoder().write(patch.bytes.subarray(0, -marker.length)) + marker
            }).join("")
            return { diff, truncated: patches.some(patch => patch.truncated) }
        },
    }
}
