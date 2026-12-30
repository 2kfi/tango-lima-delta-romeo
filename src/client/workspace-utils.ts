export const FILE_DRAG_TYPE = 'application/x-tldr-project-file'

export function getRoomId(): string | null {
  const value = new URL(window.location.href).searchParams.get('room')
  return value && /^[a-zA-Z0-9_-]{1,80}$/.test(value) ? value : null
}

export function openBoard(roomId: string) {
  const url = new URL(window.location.href)
  url.searchParams.set('room', roomId)
  window.location.assign(url.toString())
}

export function returnToBoards() {
  const url = new URL(window.location.href)
  url.searchParams.delete('room')
  window.location.assign(url.toString())
}

export function fileParent(path: string): string {
  const index = path.lastIndexOf('/')
  return index === -1 ? '' : path.slice(0, index)
}

export function fileExtension(path: string): string {
  const name = path.split('/').at(-1) ?? path
  const index = name.lastIndexOf('.')
  return index > 0 ? name.slice(index + 1).toLowerCase() : ''
}

export function isTextFile(path: string): boolean {
  return /\.(md|markdown|txt|text|js|jsx|mjs|cjs|ts|tsx|py|rs|go|java|c|cc|cpp|h|hpp|cs|php|rb|sh|bash|zsh|json|jsonc|yaml|yml|toml|xml|html|css|scss|sass|less|sql|graphql|gql|vue|svelte|swift|kt|kts|dart|lua|r|pl|ex|exs|hs|elm|clj|cljs|scala|gradle|makefile|dockerfile|gitignore|env|ini|conf|log)$/i.test(path)
}

export const MEDIA_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'mp4', 'webm', 'mov']

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB'
}
