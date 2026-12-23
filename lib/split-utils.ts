export type EditedSplit = { id?: string; name: string; amount: string }

export type SplitChanges = {
  remove: string[]
  update: { id: string; person_name: string; amount_owed: number }[]
  insert: { person_name: string; amount_owed: number }[]
}

// Work out how to save edited splits without recreating the ones that already exist,
// so each person's paid-back status is kept. Throws if an amount isn't a number.
export function plan_split_changes(loaded_ids: string[], edited: EditedSplit[]): SplitChanges {
  const people = edited
    .filter(p => p.name.trim() !== '')
    .map(p => {
      const amount_owed = parseFloat(p.amount)
      if (!Number.isFinite(amount_owed)) throw new Error(`Enter an amount for ${p.name.trim()}`)
      return { id: p.id, person_name: p.name.trim(), amount_owed }
    })

  const kept = new Set(people.map(p => p.id))
  const changes: SplitChanges = { remove: loaded_ids.filter(id => !kept.has(id)), update: [], insert: [] }
  people.forEach(({ id, ...values }) => {
    if (id) changes.update.push({ id, ...values })
    else changes.insert.push(values)
  })
  return changes
}
