export type ClassName = { id: string; name: string }

export function findClassByName(classes: ClassName[], name: string): ClassName | undefined {
  const normalized = name.trim().toLocaleLowerCase()
  return classes.find((item) => item.name.toLocaleLowerCase() === normalized)
}

export function gradeLevelForClass(name: string): string {
  const match = name.match(/^(XI{0,2}|X{1,3})/i)?.[1]
  return match && (name.length === match.length || /[\s-/]/.test(name[match.length])) ? match.toUpperCase() : 'X'
}
