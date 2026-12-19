import { main } from "./walk-cli"

process.exitCode = main(process.argv.slice(2))
