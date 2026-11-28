/** "Carlos Andrés Pérez" -> "Carlos A." : lo único del cliente que se muestra en pantallas públicas (cola, TV). */
export function maskName(name: string | null): string {
  if (!name) return "Cliente"
  const parts = name.trim().split(/\s+/)
  if (parts.length === 1) return parts[0]
  return `${parts[0]} ${parts[1][0]}.`
}
