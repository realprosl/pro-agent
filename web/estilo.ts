// El aspecto de pro-agent en el navegador, encima del de easy-ui.
export const estilo: string = `
body{padding:0}
:root{--ui-gap-y:.6rem;--lectura:52rem}
.pagina{height:100dvh}
.cabecera{padding:.7rem 1.25rem;border-bottom:1px solid var(--ui-selection);flex:none}
.cuerpo{flex:1 1 0!important;min-height:0;align-items:stretch}
.principal{height:100%;justify-content:flex-end;align-items:center;padding:0 1.25rem .6rem}
.principal>*,.principal>ui-c>*,.principal>ui-c>ui-c>*{width:100%;max-width:var(--lectura)!important}
.conversacion{flex:1 1 0!important;min-height:0;max-width:none!important;padding:1.25rem 0;display:flex;flex-direction:column;gap:.55rem;align-items:center}
.conversacion>ui-c>*,.conversacion>ui-c>ui-c>*{width:100%;max-width:var(--lectura)!important;flex:none}
.usuario{align-self:center;margin:.6rem 0;width:100%;align-items:flex-end!important}
.usuario>.ui-text{background:var(--ui-selection);padding:.55rem .95rem;border-radius:1.1rem 1.1rem .25rem 1.1rem;max-width:85%}
.respuesta{gap:.35rem;line-height:1.6}
.respuesta>.ui-text:empty{min-height:.4rem}
.titulo{font-size:1.15em;margin-top:.4rem}
.codigo{font-family:var(--ui-mono);font-size:.88em}
.bloque{background:var(--ui-surface);width:100%;padding:0 .6rem;margin:-.35rem 0}
.herramienta{flex-wrap:nowrap;font-size:.95em}
.margen{border-left:2px solid var(--ui-subtle);padding-left:.8rem;margin-left:.3rem;width:auto!important}
.recortado{max-height:16rem;overflow:auto}
.diff{width:100%}
.add{background:color-mix(in srgb,var(--ui-success) 12%,transparent);width:100%}
.del{background:color-mix(in srgb,var(--ui-danger) 12%,transparent);width:100%}
.aviso{font-size:.92em}
.permiso{background:var(--ui-surface);box-shadow:0 .4rem 1.6rem rgb(0 0 0/.35)}
.permiso .ui-row{align-items:baseline}
.entrada{background:var(--ui-surface);border-radius:1rem}
.entrada .ui-row{align-items:center}
.entrada .ui-input{background:none;border:0;outline:none;padding:.35rem .3rem;font-size:1.05em}
.entrada .clip,.entrada .clip:hover{background:none;padding:.3rem .5rem;font-size:1.1em}
.entrada .ui-picker{padding:.3rem .5rem;font-size:1.1em}
.entrada .ui-title{padding-top:.5rem;font-size:.85em}
.eleccion{border-radius:1rem;background:var(--ui-surface)}
.opcion{padding:.35rem .5rem;border-radius:.4rem;width:100%;flex-wrap:nowrap}
.opcion:hover,.elegida{background:var(--ui-selection)}
.sugerencias{border-radius:1rem;background:var(--ui-surface);padding:.4rem;margin-bottom:.4rem;max-height:18rem;overflow:auto}
.sugerencias>*,.sugerencias .ui-pressable>*{width:100%}
.sugerencias small{color:var(--ui-muted);padding:.2rem .5rem;display:block}
.sugerencia{display:flex;gap:1rem;padding:.35rem .5rem;border-radius:.4rem}
.sugerencia:hover{background:var(--ui-selection)}
.sugerencia b{min-width:8.5rem;font-weight:400}
.sugerencia.elegida b{color:var(--ui-primary);font-weight:700}
.sugerencia span{color:var(--ui-muted)}
:focus-visible:has(.ventana){outline:none}
.piezas{max-height:65dvh;overflow:auto}
.piezas>*,.piezas .ui-pressable>*{width:100%}
.piezas small{color:var(--ui-muted);padding:.4rem .5rem;display:block}
.plugin{display:flex;gap:.8rem;align-items:center;padding:.35rem .5rem;border-radius:.4rem;cursor:pointer}
.plugin:hover{background:var(--ui-selection)}
.plugin b{min-width:8.5rem;font-weight:400}
.plugin span{color:var(--ui-muted)}
.rejilla{display:grid;gap:0 1rem!important;align-items:stretch!important;justify-items:stretch;flex:1 1 0!important;min-height:0;padding:0 1.25rem .6rem}
.celda{min-width:0;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:.4rem}
.celda .conversacion{padding:1rem 0}
.barra{border-left:1px solid var(--ui-selection);padding:1rem;gap:.8rem;overflow:auto;width:21rem!important;height:100%}
@media(max-width:60rem){.barra{display:none}}
@media(max-width:40rem){.plugin b{min-width:6.5rem}.plugin span{font-size:.85em}.principal,.rejilla{padding:0 .6rem .5rem}.cabecera{padding:.5rem .8rem}}
`;
