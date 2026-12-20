/** Let reads already in Git finish, but hold new background work until the last interactive operation settles. */
export class GitActivity {
    private active = 0
    private idle?: ReturnType<typeof Promise.withResolvers<void>>

    mutating(busy: boolean) {
        this.active += busy ? 1 : -1
        if (this.active == 0) {
            this.idle?.resolve()
            this.idle = undefined
        } else {
            this.idle ??= Promise.withResolvers<void>()
        }
    }

    get busy() {
        return this.idle != undefined
    }

    async wait() {
        while (this.idle)
            await this.idle.promise
    }
}
