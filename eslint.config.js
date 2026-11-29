import js from "@eslint/js"
import reactHooks from "eslint-plugin-react-hooks"
import { defineConfig, globalIgnores } from "eslint/config"
import tseslint from "typescript-eslint"

export default defineConfig(
    globalIgnores([
        "**/node_modules/**",
        "cli/bin/**",
        "desktop/out/**",
        "desktop/dist/**",
        "tour/dist/**",
        "tour-web/dist/**",
        "skills/laneway-tour/laneway-tour.mjs",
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
        files: [
            "desktop/src/renderer/**/*.{ts,tsx}",
            "desktop/test/**/*.{ts,tsx}",
            "ui/src/**/*.{ts,tsx}",
            "diff-view/src/**/*.{ts,tsx}",
            "diff-view/test/**/*.{ts,tsx}",
            "tour/src/viewer/**/*.{ts,tsx}",
            "tour/test/**/*.{ts,tsx}",
            "tour-web/src/client/**/*.{ts,tsx}",
        ],
        extends: [reactHooks.configs.flat.recommended],
    },
    {
        // Pages other than the desktop app's share these, so they reach nothing of Electron's or the app's: no main
        // process, no IPC, no app controller.
        files: ["ui/src/**/*.{ts,tsx}", "diff-view/src/**/*.{ts,tsx}", "tour/src/viewer/**/*.{ts,tsx}"],
        rules: {
            "no-restricted-imports": ["error", {
                patterns: [{
                    regex: "^(electron|@laneway/(desktop|git|settings|cli))(/|$)|(^|/)desktop/",
                    message: "Shared renderer packages import nothing of the desktop app's.",
                }],
            }],
            "no-restricted-syntax": ["error", {
                selector: "MemberExpression[property.name='laneway'], TSIndexedAccessType[indexType.literal.value='laneway']",
                message: "Shared renderer packages read through the controller they're given, not the desktop app's IPC.",
            }],
        },
    },
    {
        // The tour tool ships as one file that runs on Node with Git alone.
        files: ["tour/src/**/*.ts"],
        // The viewer is a page of its own, built from the renderer's packages.
        ignores: ["tour/src/viewer/**"],
        rules: {
            "no-restricted-globals": ["error", { name: "Bun", message: "The tour tool runs on Node." }],
            "no-restricted-imports": ["error", {
                patterns: [{
                    regex: "^(bun(:|$)|electron|react|@laneway/(desktop|git|settings|cli|ui|diff-view))(/|$)",
                    message: "The tour tool runs on Node with Git alone, and its format imports only zod.",
                }],
            }],
        },
    },
)
