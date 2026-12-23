import { supabase } from './supabase'
import { startOfMonth, endOfMonth } from 'date-fns'
import { format_local_date, missing_occurrences, parse_local_date, recurring_occurrences } from './recurring-schedule'

export async function generate_projected_purchases(user_id: string, start_date: Date, end_date: Date) {
  // Get all active recurring expenses
  const { data: recurring_expenses, error: recurring_error } = await supabase
    .from('recurring_expenses')
    .select('*')
    .eq('user_id', user_id)
    .eq('is_active', true)

  // Occurrences the user has explicitly deleted before — never regenerate these.
  const { data: deleted_occurrences, error: deleted_error } = await supabase
    .from('deleted_recurring_occurrences')
    .select('recurring_expense_id, occurrence_date')
    .eq('user_id', user_id)

  const { data: existing, error: existing_error } = await supabase
    .from('purchases')
    .select('date, description, category_id, recurring_expense_id')
    .eq('user_id', user_id)
    .gte('date', format_local_date(start_date))
    .lte('date', format_local_date(end_date))

  // Without all three we can't tell what already exists, so don't risk creating duplicates
  const error = recurring_error || deleted_error || existing_error
  if (error) {
    console.error('[Sync] Error loading recurring purchases:', error)
    return []
  }

  const deleted_set = new Set(
    (deleted_occurrences || []).map(d => `${d.recurring_expense_id}_${d.occurrence_date}`)
  )

  return (recurring_expenses || []).flatMap(expense => {
    const dates = recurring_occurrences(expense, start_date, end_date)
      .filter(date => !deleted_set.has(`${expense.id}_${date}`))

    return missing_occurrences(expense, dates, existing || []).map(date => ({
      user_id,
      category_id: expense.category_id,
      total_amount: expense.amount,
      actual_cost: expense.amount,
      description: expense.name,
      date,
      is_projected: true,
      recurring_expense_id: expense.id,
      is_split: false,
      tags: expense.tags || null,  // Copy tags from recurring expense
    }))
  })
}

export async function sync_projected_purchases(user_id: string, month: Date) {
  const start = startOfMonth(month)
  const end = endOfMonth(month)
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  // STEP 1: Delete this month's projected purchases that came from recurring expenses,
  // so they can be regenerated. Upcoming purchases the user added by hand have no
  // recurring_expense_id and must be left alone.
  await supabase
    .from('purchases')
    .delete()
    .eq('user_id', user_id)
    .eq('is_projected', true)
    .not('recurring_expense_id', 'is', null)
    .gte('date', format_local_date(start))
    .lte('date', format_local_date(end))

  // STEP 2: Generate new purchases for the entire month
  const projected = await generate_projected_purchases(user_id, start, end)

  if (projected && projected.length > 0) {
    // Split into past and future
    const past_purchases = []
    const future_projected = []
    
    for (const p of projected) {
      const purchase_date = parse_local_date(p.date)

      if (purchase_date < today) {
        // Past date - insert as actual purchase (not projected)
        past_purchases.push({
          ...p,
          is_projected: false  // Mark as actual immediately
        })
      } else {
        // Future date - insert as projected
        future_projected.push(p)
      }
    }
    
    // Insert past purchases as actual
    if (past_purchases.length > 0) {
      for (const purchase of past_purchases) {
        const { error } = await supabase
          .from('purchases')
          .insert(purchase)
        
        if (error && !error.message.includes('duplicate') && !error.message.includes('unique')) {
          console.error('[Sync] Error inserting past purchase:', error)
        }
      }
    }
    
    // Insert future purchases as projected
    if (future_projected.length > 0) {
      for (const purchase of future_projected) {
        const { error } = await supabase
          .from('purchases')
          .insert(purchase)
        
        if (error && !error.message.includes('duplicate') && !error.message.includes('unique')) {
          console.error('[Sync] Error inserting projected purchase:', error)
        }
      }
    }
  }
}

// Convert all past projected purchases to actual purchases
// Run this periodically to catch any that were missed
export async function convert_past_projected_to_actual(user_id: string) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  // Get all projected purchases with dates in the past
  const { data: past_projected } = await supabase
    .from('purchases')
    .select('*')
    .eq('user_id', user_id)
    .eq('is_projected', true)
    .lt('date', format_local_date(today))

  if (past_projected && past_projected.length > 0) {
    console.log(`[Cleanup] Converting ${past_projected.length} past projected purchases to actual`)
    
    for (const purchase of past_projected) {
      await supabase
        .from('purchases')
        .update({ is_projected: false })
        .eq('id', purchase.id)
    }
  }
}
