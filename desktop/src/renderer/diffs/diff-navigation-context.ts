import { createContext, useContext, useSyncExternalStore } from "react"
import type { DiffNavigation } from "./diff-navigation"

export let DiffNavigationContext = createContext<DiffNavigation | undefined>(undefined)
let idle = () => () => {}
let empty = () => undefined

export function useDiffNavigation(path: string) {
    let navigation = useContext(DiffNavigationContext)
    let query = useSyncExternalStore(
        navigation?.subscribe ?? idle,
        navigation
            ? () => {
                let state = navigation.snapshot()
                return state.mode == "find" ? state.query : undefined
            }
            : empty,
    )
    let target = useSyncExternalStore(
        navigation?.subscribe ?? idle,
        navigation
            ? () => {
                let target = navigation.snapshot().target
                return target?.path == path ? target : undefined
            }
            : empty,
    )
    return { navigation, query, target }
}
