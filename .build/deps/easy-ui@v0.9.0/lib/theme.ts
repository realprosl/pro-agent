// Tema semántico: los componentes piden "primary", "muted"... y no colores fijos.
import { Color, BgColor } from "./colors"

export interface Theme {
    name: string;
    fg: Color;            // texto normal
    muted: Color;         // texto secundario
    subtle: Color;        // bordes, separadores, pistas
    primary: Color;
    accent: Color;
    success: Color;
    warning: Color;
    danger: Color;
    info: Color;
    onAccent: Color;      // texto sobre fondos de color
    bg: BgColor;          // fondo de la aplicación
    surface: BgColor;     // fondo de paneles, modales
    selection: BgColor;   // fila seleccionada
    primaryBg: BgColor;
    successBg: BgColor;
    warningBg: BgColor;
    dangerBg: BgColor;
    infoBg: BgColor;
    trackBg: BgColor;     // pista de barras de progreso, sliders
}

export const darkTheme: Theme = {
    name: "dark",
    fg: Color.SLATE_200,
    muted: Color.SLATE_400,
    subtle: Color.SLATE_600,
    primary: Color.VIOLET_400,
    accent: Color.CYAN_400,
    success: Color.EMERALD_400,
    warning: Color.AMBER_400,
    danger: Color.ROSE_400,
    info: Color.SKY_400,
    onAccent: Color.SLATE_950,
    bg: BgColor.DEFAULT,
    surface: BgColor.SLATE_900,
    selection: BgColor.SLATE_700,
    primaryBg: BgColor.VIOLET_400,
    successBg: BgColor.EMERALD_400,
    warningBg: BgColor.AMBER_400,
    dangerBg: BgColor.ROSE_400,
    infoBg: BgColor.SKY_400,
    trackBg: BgColor.SLATE_800
}

export const lightTheme: Theme = {
    name: "light",
    fg: Color.SLATE_800,
    muted: Color.SLATE_500,
    subtle: Color.SLATE_300,
    primary: Color.VIOLET_600,
    accent: Color.CYAN_600,
    success: Color.EMERALD_600,
    warning: Color.AMBER_600,
    danger: Color.ROSE_600,
    info: Color.SKY_600,
    onAccent: Color.SLATE_50,
    bg: BgColor.DEFAULT,
    surface: BgColor.SLATE_100,
    selection: BgColor.SLATE_200,
    primaryBg: BgColor.VIOLET_600,
    successBg: BgColor.EMERALD_600,
    warningBg: BgColor.AMBER_600,
    dangerBg: BgColor.ROSE_600,
    infoBg: BgColor.SKY_600,
    trackBg: BgColor.SLATE_200
}

@cppgen function native(text: string): string { return text }

// El dialecto solo crea rc<T> con `new`, y Theme es una interfaz.
function shareTheme(t: Theme): rc<Theme> {
    native("return std::make_shared<std::decay_t<decltype(t)>>(t);")
    return shareTheme(t)
}

// Compartido: son veinte cadenas, y los componentes lo piden sin parar.
let current: rc<Theme> = shareTheme(darkTheme)

/** Tema activo. */
export function theme(): rc<Theme> { return current }

/** Cambia el tema sin repintar; las aplicaciones usan `setTheme`. */
export function replaceTheme(t: Theme): void { current = shareTheme(t) }

/** Variantes semánticas que aceptan badges, botones, alertas... */
export type Variant = "primary" | "success" | "warning" | "danger" | "info" | "neutral"

export function variantColor(v: Variant): Color {
    const t = current
    if (v == "success") { return t.success }
    if (v == "warning") { return t.warning }
    if (v == "danger") { return t.danger }
    if (v == "info") { return t.info }
    if (v == "neutral") { return t.muted }
    return t.primary
}

export function variantBg(v: Variant): BgColor {
    const t = current
    if (v == "success") { return t.successBg }
    if (v == "warning") { return t.warningBg }
    if (v == "danger") { return t.dangerBg }
    if (v == "info") { return t.infoBg }
    if (v == "neutral") { return t.selection }
    return t.primaryBg
}
