// Pure date and matching rules for recurring expenses (no database access).

export type RecurringRule = {
  id: string
  name: string
  category_id: string
  frequency: string
  day_of_month?: number | null
  day_of_week?: number | null
  month_of_year?: number | null
  start_date?: string | null
  end_date?: string | null
}

export type ExistingPurchase = {
  date: string
  description: string
  category_id: string
  recurring_expense_id: string | null
}

// Format a Date as a local yyyy-MM-dd string. Date.toISOString() converts to UTC first,
// which shifts the calendar date by one day for any user not in a UTC+0 timezone.
export function format_local_date(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

// Parse a yyyy-MM-dd string as a local date. new Date('2026-01-02') is parsed as UTC
// midnight, which rolls back one day in any negative-UTC-offset timezone.
export function parse_local_date(date_str: string): Date {
  const [y, m, d] = date_str.slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d)
}

// Every date (yyyy-MM-dd) a recurring expense falls on within the range, inclusive,
// limited to its own start and end dates.
export function recurring_occurrences(rule: RecurringRule, range_start: Date, range_end: Date): string[] {
  const first = format_local_date(range_start)
  const last = format_local_date(range_end)
  const dates: string[] = []

  if (rule.frequency === 'weekly' && rule.day_of_week != null) {
    const current = new Date(range_start.getFullYear(), range_start.getMonth(), range_start.getDate())
    current.setDate(current.getDate() + ((rule.day_of_week - current.getDay() + 7) % 7))
    while (format_local_date(current) <= last) {
      dates.push(format_local_date(current))
      current.setDate(current.getDate() + 7)
    }
  } else if ((rule.frequency === 'monthly' || rule.frequency === 'yearly') && rule.day_of_month) {
    // Yearly expenses without a month default to January
    const yearly_month = (rule.month_of_year || 1) - 1
    const month = new Date(range_start.getFullYear(), range_start.getMonth(), 1)
    while (month <= range_end) {
      if (rule.frequency === 'monthly' || month.getMonth() === yearly_month) {
        // Bills due on the 29th-31st fall on the last day of shorter months
        const days_in_month = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
        const day = Math.min(rule.day_of_month, days_in_month)
        dates.push(format_local_date(new Date(month.getFullYear(), month.getMonth(), day)))
      }
      month.setMonth(month.getMonth() + 1)
    }
  }

  return dates.filter(date =>
    date >= first && date <= last &&
    (!rule.start_date || date >= rule.start_date.slice(0, 10)) &&
    (!rule.end_date || date <= rule.end_date.slice(0, 10))
  )
}

// The occurrences that have no purchase yet. Purchases are matched by the expense they came
// from, so one that was renamed, recategorized or moved to a nearby day isn't created again.
export function missing_occurrences(rule: RecurringRule, dates: string[], existing: ExistingPurchase[]): string[] {
  const available = existing.filter(p =>
    p.recurring_expense_id === rule.id ||
    (p.category_id === rule.category_id && p.description === rule.name)
  )
  const claim = (matches: (p: ExistingPurchase) => boolean) => {
    const index = available.findIndex(matches)
    if (index === -1) return false
    available.splice(index, 1)
    return true
  }

  // Exact dates first, so a moved purchase can't take another occurrence's match
  const unmatched = dates.filter(date => !claim(p => p.date === date))

  return unmatched.filter(date => !claim(p => {
    if (p.recurring_expense_id !== rule.id) return false
    if (rule.frequency !== 'weekly') return p.date.slice(0, 7) === date.slice(0, 7)
    const days_apart = Math.abs(parse_local_date(p.date).getTime() - parse_local_date(date).getTime()) / 86400000
    return Math.round(days_apart) <= 3
  }))
}
