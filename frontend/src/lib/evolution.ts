import type { Bilan } from './api'

// Un point par jour : le dernier bilan de la journée (un étudiant qui corrige ses réponses plusieurs
// fois le même jour ne doit pas fabriquer une fausse évolution).
export function unParJour(bilans: Bilan[]): Bilan[] {
  const parJour = new Map<string, Bilan>()
  for (const b of [...bilans].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    parJour.set(new Date(b.createdAt).toDateString(), b)
  }
  return [...parJour.values()]
}
