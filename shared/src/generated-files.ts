// Directories holding build output or third-party copies rather than this repository's own source.
// `build/` and `out/` are left out: their output is usually ignored, so what a change does commit there is
// hand-written (build scripts, electron-builder resources, packaging). Committed bundles there still match generatedNames.
let generatedDirectories = new Set(["node_modules", "bower_components", "vendor", "dist", "generated", "__generated__", ".generated", "pods", "obj"])
// Lock files and other whole-file tool output, matched against the lower-cased file name.
let generatedFiles = new Set([
    "package-lock.json",
    "npm-shrinkwrap.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "bun.lock",
    "bun.lockb",
    "deno.lock",
    "cargo.lock",
    "composer.lock",
    "gemfile.lock",
    "podfile.lock",
    "poetry.lock",
    "pipfile.lock",
    "uv.lock",
    "pdm.lock",
    "go.sum",
    "flake.lock",
    "mix.lock",
    "pubspec.lock",
    "packages.lock.json",
    "project.assets.json",
    "paket.lock",
    "gradle.lockfile",
    "package.resolved",
    ".terraform.lock.hcl",
])
// Name shapes code generators and bundlers produce, matched against the lower-cased file name.
let generatedNames = [
    /\.min\.(js|mjs|cjs|css)$/,
    /\.(bundle|chunk)\.(js|mjs|cjs)$/,
    /\.(js|mjs|cjs|css)\.map$/,
    /\.pb\.[a-z]+$/,
    /_pb2(_grpc)?\.py$/,
    /\.(pbjson|pbenum|pbserver|pbobjc)\.[a-z]+$/,
    /\.g\.(cs|dart|vb)$/,
    /\.freezed\.dart$/,
    /\.designer\.(cs|vb)$/,
    /\.generated\.[a-z]+$/,
    /\.gen\.[a-z]+$/,
    /_generated\.[a-z]+$/,
    /_gen\.[a-z]+$/,
    /^zz_generated/,
    /\.lock(b|file)?$/,
    /\.tfstate(\.backup)?$/,
    /\.(pbxproj|nib|xcworkspacedata|xcuserstate)$/,
    /\.(pyc|mo)$/,
]

export function isGeneratedFile(path: string) {
    let segments = path.toLowerCase().split("/")
    let name = segments.pop()!
    return generatedFiles.has(name) || generatedNames.some(pattern => pattern.test(name)) || segments.some(directory => generatedDirectories.has(directory))
}
