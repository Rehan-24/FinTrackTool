import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'

process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'http://localhost:1'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'test'

// Minimal in-memory stand-in for the Supabase queries that recurring-utils makes
let db: Record<string, any[]>
let failing_table: string | null
let next_id = 0

class Query {
  filters: ((row: any) => boolean)[] = []
  action = 'select'
  values: any
  constructor(public table: string) {}
  select() { return this }
  insert(values: any) { this.action = 'insert'; this.values = values; return this }
  delete() { this.action = 'delete'; return this }
  where(filter: (row: any) => boolean) { this.filters.push(filter); return this }
  eq(key: string, value: any) { return this.where(r => r[key] === value) }
  gte(key: string, value: any) { return this.where(r => r[key] >= value) }
  lte(key: string, value: any) { return this.where(r => r[key] <= value) }
  not(key: string, _op: 'is', value: null) { return this.where(r => r[key] !== value) }
  then(resolve: (result: any) => void) {
    if (this.table === failing_table && this.action === 'select') {
      return resolve({ data: null, error: { message: 'offline' } })
    }
    const matches = (row: any) => this.filters.every(f => f(row))
    const data = db[this.table].filter(matches)
    if (this.action === 'insert') db[this.table].push({ id: `new-${next_id++}`, ...this.values })
    if (this.action === 'delete') db[this.table] = db[this.table].filter(r => !matches(r))
    resolve({ data, error: null })
  }
}

const bill = { id: 'bill', user_id: 'me', category_id: 'cat', name: 'Bill', amount: 10, is_active: true }
const charge = { id: 'charge', user_id: 'me', category_id: 'cat', description: 'Bill', is_projected: false, recurring_expense_id: 'bill' }

const sync = async (month: string) => {
  const { supabase } = await import('../lib/supabase')
  ;(supabase as any).from = (table: string) => new Query(table)
  const { sync_projected_purchases } = await import('../lib/recurring-utils')
  const [year, m] = month.split('-').map(Number)
  await sync_projected_purchases('me', new Date(year, m - 1, 1))
  return db.purchases.map(p => `${p.date} ${p.description}`).sort()
}

beforeEach(() => {
  failing_table = null
  db = { purchases: [], recurring_expenses: [], deleted_recurring_occurrences: [] }
})

test('weekly bills appear every week, including on the 1st', async () => {
  db.recurring_expenses = [{ ...bill, frequency: 'weekly', day_of_week: 5 }]
  assert.deepEqual(await sync('2027-01'), ['01', '08', '15', '22', '29'].map(d => `2027-01-${d} Bill`))
})

test('bills due on the 31st use the last day of shorter months', async () => {
  db.recurring_expenses = [{ ...bill, frequency: 'monthly', day_of_month: 31 }]
  await sync('2027-01')
  await sync('2027-02')
  assert.deepEqual(await sync('2027-04'), ['2027-01-31 Bill', '2027-02-28 Bill', '2027-04-30 Bill'])
})

test('yearly bills only appear in their month', async () => {
  db.recurring_expenses = [{ ...bill, frequency: 'yearly', day_of_month: 29, month_of_year: 2 }]
  await sync('2027-01')
  await sync('2027-02')
  assert.deepEqual(await sync('2028-02'), ['2027-02-28 Bill', '2028-02-29 Bill'])
})

test('start and end dates are respected, inclusive', async () => {
  db.recurring_expenses = [{ ...bill, frequency: 'monthly', day_of_month: 5, start_date: '2027-02-05', end_date: '2027-03-05' }]
  for (const month of ['2027-01', '2027-02', '2027-03']) await sync(month)
  assert.deepEqual(await sync('2027-04'), ['2027-02-05 Bill', '2027-03-05 Bill'])
})

test('upcoming purchases added by hand are kept', async () => {
  db.purchases = [{ ...charge, date: '2027-02-10', description: 'Concert', is_projected: true, recurring_expense_id: null }]
  assert.deepEqual(await sync('2027-02'), ['2027-02-10 Concert'])
})

test('renamed, recategorized or moved charges are not created again', async () => {
  db.recurring_expenses = [{ ...bill, frequency: 'monthly', day_of_month: 5 }]
  db.purchases = [{ ...charge, date: '2026-11-07', description: 'Renamed', category_id: 'other' }]
  assert.deepEqual(await sync('2026-11'), ['2026-11-07 Renamed'])
})

test('a moved weekly charge only covers its own week', async () => {
  db.recurring_expenses = [{ ...bill, frequency: 'weekly', day_of_week: 1 }]
  db.purchases = [{ ...charge, date: '2026-11-10', description: 'Moved' }]
  assert.deepEqual(await sync('2026-11'), [
    '2026-11-02 Bill', '2026-11-10 Moved', '2026-11-16 Bill', '2026-11-23 Bill', '2026-11-30 Bill',
  ])
})

test('syncing twice changes nothing, and deleted occurrences stay deleted', async () => {
  db.recurring_expenses = [{ ...bill, frequency: 'weekly', day_of_week: 1 }]
  db.deleted_recurring_occurrences = [{ user_id: 'me', recurring_expense_id: 'bill', occurrence_date: '2027-02-08' }]
  const first = await sync('2027-02')
  assert.deepEqual(first, ['01', '15', '22'].map(d => `2027-02-${d} Bill`))
  assert.deepEqual(await sync('2027-02'), first)
})

test('nothing is created when existing purchases cannot be loaded', async () => {
  db.recurring_expenses = [{ ...bill, frequency: 'monthly', day_of_month: 5 }]
  failing_table = 'purchases'
  assert.deepEqual(await sync('2026-11'), [])
})
