import { useSyncExternalStore } from "react"

/**
 * A value that changes many times during one gesture: a card's position, the
 * stroke being drawn, the loose end of an arrow.
 *
 * It sits outside React state, so only the components that subscribe re-render
 * while the pointer moves. Held in the page's state it redrew every card, lane
 * and stroke on each move.
 */
export function createLiveValue<T>() {
  let value: T | null = null
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set(next: T | null) {
      value = next
      listeners.forEach((listener) => listener())
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

export type LiveValue<T> = ReturnType<typeof createLiveValue<T>>

const none = () => null

export function useLiveValue<T>(store: LiveValue<T>): T | null {
  return useSyncExternalStore(store.subscribe, store.get, none)
}
