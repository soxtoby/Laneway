import js from "@eslint/js"
import reactHooks from "eslint-plugin-react-hooks"
import { defineConfig, globalIgnores } from "eslint/config"
import tseslint from "typescript-eslint"

// The files each of the renderer's modules lets the others import (docs/renderer.md). Everything else in a module's
// folder is its own. A list shrinks as its module deepens, and adding to one widens that module's interface.
// Stylesheets are apart from this: the page's entry names them for their order in the cascade.
let rendererModules = {
    app: ["app-controller"],
    "branch-graph": ["branch-graph", "local-branch-dialog", "local-branches", "worktree-actions", "worktree-controls", "worktree-dialog"],
    changes: ["composition", "discard", "historical-edit", "historical-edit-banner", "removed-commits", "transfer"],
    columns: ["comparison-picker", "comparison-picker-dialog", "workspace-columns"],
    commits: ["commit-composer", "commit-trail", "reword", "working-changes"],
    diffs: [
        "audio-diff",
        "audio-files",
        "diff-files",
        "diff-lines",
        "diff-navigation",
        "diff-navigation-context",
        "diff-panel",
        "diff-patch",
        "diff-renderer",
        "image-diff",
        "image-files",
        "markdown-diff",
        "markdown-files",
        "test-files",
    ],
    inspection: ["diff-column", "diff-readers", "file-history", "file-list", "file-list-view", "file-tree", "inspection"],
    "pull-requests": ["commit-users", "github", "github-offer", "pull-request-column", "pull-requests", "pull-requests-panel"],
    repositories: [
        "icon-choice",
        "icon-pickers",
        "missing-repository",
        "repositories",
        "repository-changes",
        "repository-entry",
        "repository-entry-dialogs",
        "repository-icon-images",
        "repository-identity",
        "repository-identity-dialog",
        "repository-panel",
        "repository-tile",
        "welcome",
    ],
    scripts: ["file-scripts", "repository-scripts", "script-button", "script-dialog"],
    stashes: ["stash-column", "stashes"],
    state: ["git-activity", "notice", "shared-snapshot", "store", "use-snapshot"],
    sync: [
        "background-fetch",
        "branch-rebase",
        "conflict-resolution",
        "conflicts",
        "publish",
        "publish-control",
        "pull-control",
        "pull-dialog",
        "pull-latest",
        "rebase-dialog",
    ],
    tours: ["tour-column", "tour-generation", "tours"],
    ui: [
        "avatar",
        "column-divider",
        "commit-age",
        "commit-menu",
        "context-menu",
        "controls",
        "dense-row",
        "dialog-header",
        "editable-name",
        "failure-text",
        "file-paths",
        "form-error",
        "icon-nodes",
        "icons",
        "kit/Button",
        "kit/Checkbox",
        "kit/Content",
        "kit/Dialog",
        "kit/Disclosure",
        "kit/Form",
        "kit/Menu",
        "kit/Modal",
        "kit/Popover",
        "kit/ProgressBar",
        "kit/ProgressCircle",
        "kit/SearchField",
        "kit/SegmentedControl",
        "kit/Select",
        "kit/Tabs",
        "kit/TextField",
        "kit/Toast",
        "kit/ToggleButton",
        "kit/Tooltip",
        "kit/icons",
        "selection",
        "text-score",
    ],
    workspace: ["auxiliary-columns", "branch-workspace", "comparison-columns", "history-feedback", "stash-columns", "worktree-columns"],
}
// The modules features build on, each importing only itself and the ones before it.
let baseModules = ["state", "ui", "diffs", "workspace"]
// The renderer's drawing code reads through what it's given, so it runs without Electron or the app's own state.
let drawnApart = {
    regex: "^(electron|@laneway/(desktop|git|settings|cli))(/|$)|(^|/)(desktop|main|preload)/",
    message: "This draws from what it's given, and imports nothing of Electron's or the main process's.",
}
// The tour viewer shows a tour it's handed, so beyond its own folder it imports only what features build on and the
// tour format.
let viewerApart = {
    regex: "^\\.\\./(?!\\.\\./(state|ui|diffs)/|\\.\\./\\.\\./tour/)",
    message: "The tour viewer imports only state, ui, diffs and the tour format from outside its folder.",
}

/** The imports a file of one renderer module may not make of the others. */
function modulePatterns(name) {
    let others = Object.keys(rendererModules).filter(other => other != name)
    let base = baseModules.indexOf(name)
    let above = others.filter(other => base >= 0 && !baseModules.slice(0, base).includes(other))
    return [
        ...(above.length ? [{ regex: `^(\\.\\./)+(${above.join("|")})/`, message: `${name} is built on by the features, so it imports none of them.` }] : []),
        ...others.map(other => ({
            regex: `^(\\.\\./)+${other}/(?!(${rendererModules[other].join("|")})$)(?!.*\\.css$)`,
            message: `${other} keeps this file to itself: import what rendererModules in eslint.config.js lists for it.`,
        })),
    ]
}

export default defineConfig(
    globalIgnores([
        "**/node_modules/**",
        "cli/bin/**",
        "desktop/out/**",
        "desktop/dist/**",
        "skills/screenshot-walkthrough/screenshot-walkthrough.mjs",
        ".tmp/**",
        "tmp/**",
        "prototype/**",
    ]),
    {
        files: ["**/*.js"],
        extends: [js.configs.recommended],
    },
    {
        files: ["**/*.{ts,tsx}"],
        extends: [tseslint.configs.recommended],
        rules: {
            "prefer-const": "off",
            "@typescript-eslint/consistent-type-imports": "error",
        },
    },
    {
        files: ["desktop/src/renderer/**/*.{ts,tsx}", "desktop/test/**/*.{ts,tsx}"],
        extends: [reactHooks.configs.flat.recommended],
    },
    ...Object.keys(rendererModules).map(name => ({
        files: [`desktop/src/renderer/${name}/**/*.{ts,tsx}`],
        rules: {
            "no-restricted-imports": ["error", { patterns: [...modulePatterns(name), ...(["ui", "diffs"].includes(name) ? [drawnApart] : [])] }],
        },
    })),
    {
        files: ["desktop/src/renderer/tours/viewer/**/*.{ts,tsx}"],
        rules: { "no-restricted-imports": ["error", { patterns: [...modulePatterns("tours"), drawnApart, viewerApart] }] },
    },
    {
        files: ["desktop/src/renderer/ui/**/*.{ts,tsx}", "desktop/src/renderer/diffs/**/*.{ts,tsx}", "desktop/src/renderer/tours/viewer/**/*.{ts,tsx}"],
        rules: {
            "no-restricted-syntax": ["error", {
                selector: "MemberExpression[property.name='laneway'], TSIndexedAccessType[indexType.literal.value='laneway']",
                message: "This reads through the controller it's given, not the desktop app's IPC.",
            }],
        },
    },
    {
        // The tour tool ships as one file that runs on Node with Git alone.
        files: ["desktop/src/tour/**/*.ts"],
        rules: {
            "no-restricted-globals": ["error", { name: "Bun", message: "The tour tool runs on Node." }],
            "no-restricted-imports": ["error", {
                patterns: [{
                    regex: "^(bun(:|$)|electron|react|@laneway/(desktop|git|settings|cli|ui|diff-view))(/|$)|(^|/)(main|preload|renderer)/",
                    message: "The tour tool runs on Node with Git alone, and its format imports only zod.",
                }],
            }],
        },
    },
)
