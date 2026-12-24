// Señales: un valor que sabe quién lo lee.
//
// Leer con `get()` dentro de un componente, un `computed` o un `effect` lo
// suscribe; escribir con `set()` avisa solo a esos. No hay que declarar
// dependencias ni usar selectores para evitar renders.
//
// Signal<T> es un asa a una celda compartida: copiarla comparte el valor, y se
// puede escribir desde otro fichero (el dialecto no deja modificar un import,
// pero aquí solo se modifica la celda).

import { call, callVoid, callWith, outlives } from "./call"

/** Algo que se puede observar: la lista de quienes lo han leído. */
export class Source {
    observers: rc<Observer>[] = []
}

/** Algo que observa: un componente, un `computed`, un `effect` o `subscribe`. */
export class Observer {
    sources: rc<Source>[] = []
    /** Una fuente ha cambiado. */
    changed: () => void
    /** Solo en `computed`: recalcula el valor. */
    update: () => void

    constructor(changed: () => void, update: () => void) {
        this.changed = changed
        this.update = update
    }
}

export function noop(): void {}

// Pila de observadores en ejecución; el último es quien lee. Uno de más sirve
// para leer sin suscribirse (ver `untracked`).
let reading: rc<Observer>[] = []
let muted = 0

export function beginTracking(o: rc<Observer>): void {
    reading.push(o)
}

export function endTracking(): void {
    reading.pop()
}

/** Suscribe a `source` a quien se esté ejecutando ahora. */
export function track(source: rc<Source>): void {
    if (reading.length == 0 || muted > 0) { return }
    let o: rc<Observer> = reading[reading.length - 1]
    for (let i = 0; i < o.sources.length; i++) {
        if (o.sources[i] == source) { return }
    }
    let s: rc<Source> = source
    o.sources.push(s)
    s.observers.push(o)
}

/** Avisa a todos los que leyeron `source`. */
export function notify(source: rc<Source>): void {
    // Copia: un aviso puede suscribir o desuscribir.
    const observers = source.observers
    for (let i = 0; i < observers.length; i++) { callVoid(observers[i].changed) }
}

/** Olvida todo lo que `observer` había leído. */
export function unsubscribeAll(observer: rc<Observer>): void {
    let o: rc<Observer> = observer
    for (let i = 0; i < o.sources.length; i++) {
        let s: rc<Source> = o.sources[i]
        for (let j = 0; j < s.observers.length; j++) {
            if (s.observers[j] == observer) {
                s.observers[j] = s.observers[s.observers.length - 1]
                s.observers.pop()
                break
            }
        }
    }
    o.sources = []
}

/** Ejecuta `read` sin suscribir a nadie a lo que lea. */
export function untracked<T>(read: () => T): T {
    muted = muted + 1
    const value = read()
    muted = muted - 1
    return value
}

@cppgen function native(text: string): string { return text }

// Números, strings, booleanos y enums se comparan, y escribir el mismo valor no
// avisa a nadie. Arrays y objetos cuentan siempre como cambio: compararlos
// puede costar más que repintar.
function unchanged<T>(a: T, b: T): boolean {
    native("using V = std::decay_t<decltype(a)>; if constexpr (std::is_arithmetic_v<V> || std::is_enum_v<V> || std::is_same_v<V, std::string>) { return a == b; } else { return false; }")
    return false
}

// ── Signal ──────────────────────────────────────────────────────────────

export class Cell<T> {
    value: T
    source: rc<Source>

    constructor(value: T) {
        this.value = value
        this.source = new Source()
    }
}

function write<T>(cell: rc<Cell<T>>, value: T): void {
    if (unchanged<T>(cell.value, value)) { return }
    let c: rc<Cell<T>> = cell
    c.value = value
    notify(c.source)
}

export class Signal<T> {
    cell: rc<Cell<T>>

    constructor(cell: rc<Cell<T>>) {
        this.cell = cell
    }

    /** El valor. Suscribe a quien lo lee. */
    get(): T {
        track(this.cell.source)
        return this.cell.value
    }

    /** El valor, sin suscribirse. */
    peek(): T { return this.cell.value }

    /** Cambia el valor y avisa a quien lo haya leído. */
    set(value: T): void { write<T>(this.cell, value) }

    /** Calcula el valor siguiente a partir del actual. */
    update(change: (value: T) => T): void { write<T>(this.cell, change(this.cell.value)) }

    /** Llama a `listener` en cada cambio. Devuelve la función para dejar de hacerlo. */
    subscribe(listener: (value: T) => void): () => void {
        return listen<T>(this.cell, listener)
    }
}

function listen<T>(cell: rc<Cell<T>>, listener: (value: T) => void): () => void {
    let c: rc<Cell<T>> = cell
    const o: rc<Observer> = new Observer(() => { callWith<T>(listener, c.value) }, noop)
    let mine: rc<Observer> = o
    mine.sources.push(c.source)
    c.source.observers.push(o)
    return () => { unsubscribeAll(o) }
}

/** Crea una señal. Vale a nivel de fichero (estado global) o suelta. */
export function signal<T>(initial: T): Signal<T> {
    const cell: rc<Cell<T>> = new Cell<T>(initial)
    return new Signal<T>(cell)
}

// ── Computed ────────────────────────────────────────────────────────────

// Valores derivados por recalcular. Se ponen al día todos juntos antes de
// renderizar, o antes si alguien lee uno.
let outdated: rc<Observer>[] = []

/** Recalcula los `computed` pendientes; solo avisan los que cambian de valor. */
export function settleComputed(): void {
    while (outdated.length > 0) {
        const o = outdated[0]
        outdated = outdated.slice(1)
        callVoid(o.update)
    }
}

export class ComputedCell<T> {
    fn: () => T
    /** Un elemento, o ninguno si aún no se ha calculado. */
    value: T[] = []
    source: rc<Source>
    observer: rc<Observer>
    queued: boolean = false

    constructor(fn: () => T, observer: rc<Observer>) {
        this.fn = fn
        this.source = new Source()
        this.observer = observer
    }
}

function evaluate<T>(fn: () => T, observer: rc<Observer>): T {
    unsubscribeAll(observer)
    beginTracking(observer)
    const value = call<T>(fn)
    endTracking()
    return value
}

function recompute<T>(cell: rc<ComputedCell<T>>): void {
    let c: rc<ComputedCell<T>> = cell
    c.queued = false
    const value = evaluate<T>(c.fn, c.observer)
    if (unchanged<T>(c.value[0], value)) { return }
    c.value = [value]
    notify(c.source)
}

function enqueue<T>(cell: rc<ComputedCell<T>>): void {
    let c: rc<ComputedCell<T>> = cell
    if (c.queued) { return }
    c.queued = true
    outdated.push(c.observer)
}

/** Crea la celda de un `computed` (la comparten `computed` y `useComputed`). */
export function computedCell<T>(fn: () => T): rc<ComputedCell<T>> {
    outlives(() => { fn() })
    let observer: rc<Observer> = new Observer(noop, noop)
    let cell: rc<ComputedCell<T>> = new ComputedCell<T>(fn, observer)
    cell.value = [evaluate<T>(fn, observer)]
    observer.changed = () => { enqueue<T>(cell) }
    observer.update = () => { recompute<T>(cell) }
    return cell
}

/** Cambia la función de un `computed` y lo recalcula sin avisar. */
export function replaceComputed<T>(cell: rc<ComputedCell<T>>, fn: () => T): void {
    let c: rc<ComputedCell<T>> = cell
    c.fn = fn
    c.value = [evaluate<T>(fn, c.observer)]
}

/** Deja de observar (rompe además el ciclo celda → observador → celda). */
export function disposeObserver(observer: rc<Observer>): void {
    let o: rc<Observer> = observer
    unsubscribeAll(o)
    o.changed = noop
    o.update = noop
}

export class Computed<T> {
    cell: rc<ComputedCell<T>>

    constructor(cell: rc<ComputedCell<T>>) {
        this.cell = cell
    }

    /** El valor, siempre al día. Suscribe a quien lo lee. */
    get(): T {
        settleComputed()
        track(this.cell.source)
        return this.cell.value[0]
    }

    /** El valor al día, sin suscribirse. */
    peek(): T {
        settleComputed()
        return this.cell.value[0]
    }
}

/**
 * Valor derivado de otras señales. Se recalcula cuando cambia alguna, y si el
 * resultado es el mismo nadie se vuelve a renderizar:
 *
 *   export const pendientes = computed<number>(() => contar(tareas.get()))
 */
export function computed<T>(fn: () => T): Computed<T> {
    return new Computed<T>(computedCell<T>(fn))
}

// ── Effect ──────────────────────────────────────────────────────────────

let dueEffects: rc<Observer>[] = []
let wake: () => void = noop

/** Quién programa una actualización cuando algo cambia fuera de una tecla. */
export function onWake(fn: () => void): void { wake = fn }

export function requestUpdate(): void { callVoid(wake) }

/** Ejecuta los `effect` cuyas señales cambiaron. Devuelve si había alguno. */
export function runEffects(): boolean {
    if (dueEffects.length == 0) { return false }
    const due = dueEffects
    dueEffects = []
    for (let i = 0; i < due.length; i++) { callVoid(due[i].update) }
    return true
}

/**
 * Ejecuta `fn` ahora y cada vez que cambie una señal que haya leído (después de
 * pintar). Devuelve la función que lo detiene.
 */
export function effect(fn: () => void): () => void {
    outlives(fn)
    let o: rc<Observer> = new Observer(noop, noop)
    const run = () => {
        unsubscribeAll(o)
        beginTracking(o)
        callVoid(fn)
        endTracking()
    }
    o.changed = () => {
        for (let i = 0; i < dueEffects.length; i++) {
            if (dueEffects[i] == o) { return }
        }
        dueEffects.push(o)
        callVoid(wake)
    }
    o.update = run
    run()
    return () => { disposeObserver(o) }
}
