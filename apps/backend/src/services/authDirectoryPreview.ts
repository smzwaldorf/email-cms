import type { SmzDirectoryGraph } from '#/auth'
import { projectFamilyChildren, type projectClassAliases } from './identityDirectory'

type Aliases = ReturnType<typeof projectClassAliases>

export function compositionClasses(aliases: Aliases) {
  return aliases.map(c => ({ id: c.id, classCode: c.code, className: c.name, canonicalSortKey: c.code }))
}

export function previewGuardian(directory: SmzDirectoryGraph, familyId: string, aliases: Aliases) {
  if (!directory.families.some(f => f.id === familyId)) {
    throw new Error(`SMZ family ${familyId} was not found in the current directory scope`)
  }
  const adults = new Set(directory.people.filter(p => p.kind === 'adult').map(p => p.id))
  const [guardianId] = directory.familyMemberships
    .filter(m => m.familyId === familyId && adults.has(m.personId) && ['father', 'mother', 'guardian'].includes(m.relationship))
    .map(m => m.personId).sort()
  return {
    guardianId: guardianId ?? `preview:${familyId}`,
    guardianEmail: 'preview@example.invalid',
    familyId,
    children: projectFamilyChildren(directory, familyId, aliases),
  }
}
