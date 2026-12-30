const icons = import.meta.glob('./icons/*.svg', { query: '?raw', eager: true, import: 'default' }) as Record<string, string>

type Props = { name: string; className?: string }

export function Icon({ name, className }: Props) {
  const raw = icons[`./icons/${name}.svg`]
  const cls = ['icon', className].filter(Boolean).join(' ')
  if (!raw) return <span className={cls} aria-hidden="true" />
  return <span className={cls} aria-hidden="true" dangerouslySetInnerHTML={{ __html: raw }} />
}
