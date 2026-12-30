// Room configuration is authoritative on the server. No renderer dependencies.
export const normalizeLayout = layout => layout === 'maze' ? 'maze' : 'classic'
export const normalizeTheme = theme => ['temple', 'neon', 'christmas'].includes(theme) ? theme : 'temple'

export function arenaName(layout, theme) {
 const l = normalizeLayout(layout), t = normalizeTheme(theme)
 if(t === 'christmas') return l === 'maze' ? 'Christmas maze' : 'Christmas ruins'
 if(t === 'neon') return l === 'maze' ? 'Neon maze' : 'Neon ruins'
 return l === 'maze' ? 'Labyrinth' : 'Classic ruins'
}

// Only the room creator chooses the arena. Joiners choose their name/model,
// and obtain the arena in the server's room snapshot.
export function roomEntry({action, code, name, layout, theme, characterId}) {
 const entry = {action, name, characterId}
 if(action === 'create') return {...entry, layout: normalizeLayout(layout), theme: normalizeTheme(theme)}
 return {...entry, code}
}
