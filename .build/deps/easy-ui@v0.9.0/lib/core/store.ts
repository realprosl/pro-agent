// Store global al estilo Zustand, hecho con una señal: se declara una vez a
// nivel de fichero y cualquier componente lo lee y lo cambia, sin props.
//
//   export const app = createStore<AppState>(inicial)
//   app.get().count                         // en un componente: lo suscribe
//   app.set(siguiente)
//   useStore(app, (s: AppState) => s.count)  // solo renderiza si cambia count
import { Signal, signal } from "./signal"

// Los métodos de Store llaman a estas funciones en vez de a `this.state.get()`:
// etsc cree que un método que llama a otro sobre `this` lo modifica, y entonces
// las closures que usan el store lo capturan por referencia y queda colgando.
function readState<T>(state: Signal<T>): T { return state.get() }
function peekState<T>(state: Signal<T>): T { return state.peek() }
function writeState<T>(state: Signal<T>, next: T): void { state.set(next) }
function changeState<T>(state: Signal<T>, change: (state: T) => T): void { state.update(change) }
function watchState<T>(state: Signal<T>, listener: (state: T) => void): () => void { return state.subscribe(listener) }

export class Store<T> {
    state: Signal<T>
    initial: T

    constructor(state: Signal<T>, initial: T) {
        this.state = state
        this.initial = initial
    }

    /** El estado. Suscribe al componente que lo lee. */
    get(): T { return readState<T>(this.state) }

    /** El estado, sin suscribirse. */
    peek(): T { return peekState<T>(this.state) }

    /** Sustituye el estado. */
    set(next: T): void { writeState<T>(this.state, next) }

    /** Calcula el estado siguiente a partir del actual. */
    update(change: (state: T) => T): void { changeState<T>(this.state, change) }

    /** Vuelve al estado inicial. */
    reset(): void { writeState<T>(this.state, this.initial) }

    /** Llama a `listener` en cada cambio (p. ej. para guardar en disco). */
    subscribe(listener: (state: T) => void): () => void { return watchState<T>(this.state, listener) }
}

/** Crea un store con su estado inicial. */
export function createStore<T>(initial: T): Store<T> {
    return new Store<T>(signal<T>(initial), initial)
}
