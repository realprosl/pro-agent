// Llamadas a las funciones que guarda el motor (render de un componente, pintado
// de una vista, reacciones a una señal).
//
// Se hacen desde C++ porque etsc, al seguir una closure guardada que se ejecuta
// dentro de otra, cree que sus variables capturadas aún no existen (E4001).

@cppgen function native(text: string): string { return text }

/** `fn()` */
export function call<T>(fn: () => T): T {
    native("return fn();")
    return call<T>(fn)
}

/** `fn()` */
export function callVoid(fn: () => void): void {
    native("fn();")
}

/** `fn(value)` */
export function callWith<T>(fn: (value: T) => void, value: T): void {
    native("fn(value);")
}

// Guardar una closure en el motor la hace vivir más que la función que la creó.
// etsc solo lo ve si acaba en una variable global; estas líneas no se ejecutan
// nunca, pero hacen que avise (E4210) si la closure modifica una variable local,
// en lugar de compilar un programa que la usaría ya destruida.
let never = false
let keptVoid: (() => void)[] = []

/** Declara que `fn` se guarda. */
export function outlives(fn: () => void): void {
    if (never) { keptVoid.push(fn) }
}
