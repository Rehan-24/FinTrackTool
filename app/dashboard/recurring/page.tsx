'use client'

import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { Plus, Trash2, ToggleLeft, ToggleRight, Edit2, X } from 'lucide-react'
import { format } from 'date-fns'

// Parse yyyy-MM-dd as a local date (not UTC) to avoid timezone off-by-one bugs
const parse_local = (date_str: string) => {
  const [y, m, d] = date_str.split('-').map(Number)
  return new Date(y, m - 1, d)
}

type Category = {
  id: string
  name: string
  color: string
}

type RecurringExpense = {
  id: string
  name: string
  amount: number
  frequency: string
  day_of_month: number | null
  day_of_week: number | null
  is_active: boolean
  category_id: string
  tags?: string[] | null
  start_date?: string | null
  end_date?: string | null
  category: {
    name: string
    color: string
  }
}

export default function RecurringExpensesPage() {
  const [recurring, setRecurring] = useState<RecurringExpense[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [show_add_form, setShowAddForm] = useState(false)
  const [edit_recurring, setEditRecurring] = useState<RecurringExpense | null>(null)
  
  // Form state
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [category_id, setCategoryId] = useState('')
  const [frequency, setFrequency] = useState('monthly')
  const [day_of_month, setDayOfMonth] = useState('1')
  const [day_of_week, setDayOfWeek] = useState('1')
  const [month_of_year, setMonthOfYear] = useState('1') // For yearly recurring
  const [tags, setTags] = useState<string[]>([])
  const [tag_input, setTagInput] = useState('')
  const [available_tags, setAvailableTags] = useState<string[]>([])
  const [show_tag_suggestions, setShowTagSuggestions] = useState(false)
  
  // Start/End dates
  const [has_start_date, setHasStartDate] = useState(false)
  const [start_date, setStartDate] = useState('')
  const [has_end_date, setHasEndDate] = useState(false)
  const [end_date, setEndDate] = useState('')

  useEffect(() => {
    load_data()
  }, [])

  const load_data = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      // Load categories
      const { data: cats } = await supabase
        .from('categories')
        .select('id, name, color')
        .eq('user_id', user.id)
        .order('name')

      if (cats) {
        setCategories(cats)
        if (cats.length > 0 && !category_id) setCategoryId(cats[0].id)
      }

      // Load recurring expenses
      const { data: recurring_data } = await supabase
        .from('recurring_expenses')
        .select('*, category:categories(name, color)')
        .eq('user_id', user.id)
        .order('name')

      if (recurring_data) setRecurring(recurring_data)

      // Load existing tags from recurring expenses and purchases
      const { data: recurring_tags } = await supabase
        .from('recurring_expenses')
        .select('tags')
        .eq('user_id', user.id)
        .not('tags', 'is', null)

      const { data: purchase_tags } = await supabase
        .from('purchases')
        .select('tags')
        .eq('user_id', user.id)
        .not('tags', 'is', null)

      const all_tags = new Set<string>()
      recurring_tags?.forEach(r => {
        if (r.tags) r.tags.forEach((tag: string) => all_tags.add(tag))
      })
      purchase_tags?.forEach(p => {
        if (p.tags) p.tags.forEach((tag: string) => all_tags.add(tag))
      })
      setAvailableTags(Array.from(all_tags).sort())
    } catch (err) {
      console.error('Error loading data:', err)
    } finally {
      setLoading(false)
    }
  }

  const add_recurring = async (e: React.FormEvent) => {
    e.preventDefault()
    
    try {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      const { error } = await supabase
        .from('recurring_expenses')
        .insert({
          user_id: user.id,
          category_id,
          name,
          amount: parseFloat(amount),
          frequency,
          day_of_month: frequency === 'monthly' || frequency === 'yearly' ? parseInt(day_of_month) : null,
          day_of_week: frequency === 'weekly' ? parseInt(day_of_week) : null,
          month_of_year: frequency === 'yearly' ? parseInt(month_of_year) : null,
          is_active: true,
          tags: tags.length > 0 ? tags : null,
          start_date: has_start_date && start_date ? start_date : null,
          end_date: has_end_date && end_date ? end_date : null,
        })

      if (error) throw error

      setShowAddForm(false)
      reset_form()
      load_data()
    } catch (err) {
      console.error('Error adding recurring expense:', err)
      alert('Failed to add recurring expense')
    }
  }

  const update_recurring = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!edit_recurring) return
    
    try {
      // Warn user if changing amount
      if (edit_recurring.amount !== parseFloat(amount)) {
        if (!confirm('⚠️ Warning: Changing this recurring expense amount will update all previous entries tied to this expense in your history. Continue?')) {
          return
        }
      }
      
      const update_data = {
        category_id,
        name,
        amount: parseFloat(amount),
        frequency,
        day_of_month: frequency === 'monthly' || frequency === 'yearly' ? parseInt(day_of_month) : null,
        day_of_week: frequency === 'weekly' ? parseInt(day_of_week) : null,
        month_of_year: frequency === 'yearly' ? parseInt(month_of_year) : null,
        tags: tags.length > 0 ? tags : null,
        start_date: has_start_date && start_date ? start_date : null,
        end_date: has_end_date && end_date ? end_date : null,
      }

      console.log('Updating recurring expense with:', update_data)
      console.log('Tags state:', tags)

      const { error, data: updated } = await supabase
        .from('recurring_expenses')
        .update(update_data)
        .eq('id', edit_recurring.id)
        .select()

      if (error) {
        console.error('Update error:', error)
        throw error
      }

      console.log('Successfully updated recurring:', updated)

      setEditRecurring(null)
      reset_form()
      load_data()
    } catch (err) {
      console.error('Error updating recurring expense:', err)
      alert('Failed to update recurring expense: ' + (err as any).message)
    }
  }

  const toggle_active = async (id: string, current_status: boolean) => {
    try {
      const { error } = await supabase
        .from('recurring_expenses')
        .update({ is_active: !current_status })
        .eq('id', id)

      if (error) throw error
      load_data()
    } catch (err) {
      console.error('Error toggling status:', err)
    }
  }

  const delete_recurring = async (id: string) => {
    if (!confirm(
      '⚠️ Warning: Deleting this recurring expense can also permanently delete every past charge it created, including from your history.\n\n' +
      'To stop future charges and keep your history, cancel and pause it instead.\n\nDelete it anyway?'
    )) return

    try {
      const { error } = await supabase
        .from('recurring_expenses')
        .delete()
        .eq('id', id)

      if (error) throw error
      load_data()
    } catch (err) {
      console.error('Error deleting:', err)
      alert('Failed to delete')
    }
  }

  const start_edit = (rec: RecurringExpense) => {
    setEditRecurring(rec)
    setName(rec.name)
    setAmount(rec.amount.toString())
    setCategoryId(rec.category_id)
    setFrequency(rec.frequency)
    setDayOfMonth(rec.day_of_month?.toString() || '1')
    setDayOfWeek(rec.day_of_week?.toString() || '1')
    setMonthOfYear((rec as any).month_of_year?.toString() || '1')
    setTags(rec.tags || [])
    
    // Load start/end dates
    setHasStartDate(!!rec.start_date)
    setStartDate(rec.start_date || '')
    setHasEndDate(!!rec.end_date)
    setEndDate(rec.end_date || '')
  }

  const reset_form = () => {
    setName('')
    setAmount('')
    setFrequency('monthly')
    setDayOfMonth('1')
    setDayOfWeek('1')
    setMonthOfYear('1')
    setTags([])
    setTagInput('')
    setHasStartDate(false)
    setStartDate('')
    setHasEndDate(false)
    setEndDate('')
    if (categories.length > 0) setCategoryId(categories[0].id)
  }

  const get_frequency_display = (rec: RecurringExpense) => {
    if (rec.frequency === 'monthly') {
      return `Monthly on the ${rec.day_of_month}${getOrdinalSuffix(rec.day_of_month!)}`
    } else if (rec.frequency === 'weekly') {
      const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
      return `Weekly on ${days[rec.day_of_week!]}`
    } else if (rec.frequency === 'yearly') {
      const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
      const month = (rec as any).month_of_year ? months[(rec as any).month_of_year - 1] : 'January'
      const day = rec.day_of_month || 1
      return `Yearly on ${month} ${day}${getOrdinalSuffix(day)}`
    }
    return rec.frequency
  }

  const getOrdinalSuffix = (day: number) => {
    if (day > 3 && day < 21) return 'th'
    switch (day % 10) {
      case 1: return 'st'
      case 2: return 'nd'
      case 3: return 'rd'
      default: return 'th'
    }
  }

  const total_monthly = recurring.reduce((sum, r) => {
    if (!r.is_active) return sum
    if (r.frequency === 'monthly') return sum + parseFloat(r.amount.toString())
    if (r.frequency === 'weekly') return sum + (parseFloat(r.amount.toString()) * 4.33)
    if (r.frequency === 'yearly') return sum + (parseFloat(r.amount.toString()) / 12)
    return sum
  }, 0)

  // Helper to check if recurring is expired
  const is_recurring_expired = (rec: RecurringExpense) => {
    if (!rec.end_date) return false
    const end = parse_local(rec.end_date)
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    return end < today
  }

  // Sort recurring: active first, expired last
  const sorted_recurring = [...recurring].sort((a, b) => {
    const a_expired = is_recurring_expired(a)
    const b_expired = is_recurring_expired(b)
    if (a_expired && !b_expired) return 1
    if (!a_expired && b_expired) return -1
    // Both same status, keep original order
    return 0
  })

  if (loading) {
    return <div className="flex items-center justify-center h-screen">Loading...</div>
  }

  return (
    <div className="flex-1 overflow-y-auto pb-20 lg:pb-0">
      <div className="p-4 md:p-8">
        <div className="mb-6 md:mb-8">
          <div className="mb-4">
            <h2 className="text-2xl md:text-3xl font-bold text-gray-800">Recurring Expenses</h2>
            <p className="text-gray-600 mt-1 text-sm md:text-base">Manage monthly and weekly bills</p>
          </div>
          <button
            onClick={() => setShowAddForm(true)}
            className="w-full md:w-auto flex items-center justify-center gap-2 bg-orange-600 text-white px-6 py-3 rounded-lg font-medium hover:bg-orange-700 transition"
          >
            <Plus size={20} />
            Add Recurring
          </button>
        </div>

        {/* Total Card */}
        {recurring.length > 0 && (
          <div className="bg-gradient-to-br from-orange-500 to-orange-600 text-white rounded-lg p-6 mb-6">
            <div className="text-sm opacity-90 mb-1">Estimated Monthly Recurring</div>
            <div className="text-4xl font-bold">${total_monthly.toFixed(2)}</div>
            <div className="text-sm mt-2 opacity-80">
              {recurring.filter(r => r.is_active).length} active • {recurring.filter(r => !r.is_active).length} paused
            </div>
          </div>
        )}

        {/* Add/Edit Form Modal */}
        {(show_add_form || edit_recurring) && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center p-4 z-50 overflow-y-auto">
            <div className="bg-white rounded-lg p-6 max-w-md w-full max-h-[90vh] overflow-y-auto">
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-xl font-bold text-gray-800">
                  {edit_recurring ? 'Edit Recurring Expense' : 'Add Recurring Expense'}
                </h3>
                <button
                  onClick={() => {
                    edit_recurring ? setEditRecurring(null) : setShowAddForm(false)
                    reset_form()
                  }}
                  className="text-gray-500 hover:text-gray-700"
                >
                  <X size={24} />
                </button>
              </div>
              
              <form onSubmit={edit_recurring ? update_recurring : add_recurring} className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Name
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Netflix, Rent, Gym"
                    className="w-full px-3 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Amount
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-3 text-gray-500">$</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      placeholder="0.00"
                      className="w-full pl-10 pr-3 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                      required
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Category
                  </label>
                  <select
                    value={category_id}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full px-3 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                    required
                  >
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Frequency
                  </label>
                  <select
                    value={frequency}
                    onChange={(e) => setFrequency(e.target.value)}
                    className="w-full px-3 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="weekly">Weekly</option>
                    <option value="yearly">Yearly</option>
                  </select>
                </div>
                {frequency === 'monthly' && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Day of Month
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="31"
                      value={day_of_month}
                      onChange={(e) => setDayOfMonth(e.target.value)}
                      className="w-full px-3 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                    />
                  </div>
                )}
                {frequency === 'weekly' && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Day of Week
                    </label>
                    <select
                      value={day_of_week}
                      onChange={(e) => setDayOfWeek(e.target.value)}
                      className="w-full px-3 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                    >
                      <option value="0">Sunday</option>
                      <option value="1">Monday</option>
                      <option value="2">Tuesday</option>
                      <option value="3">Wednesday</option>
                      <option value="4">Thursday</option>
                      <option value="5">Friday</option>
                      <option value="6">Saturday</option>
                    </select>
                  </div>
                )}
                {frequency === 'yearly' && (
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Month
                      </label>
                      <select
                        value={month_of_year}
                        onChange={(e) => setMonthOfYear(e.target.value)}
                        className="w-full px-3 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                      >
                        <option value="1">January</option>
                        <option value="2">February</option>
                        <option value="3">March</option>
                        <option value="4">April</option>
                        <option value="5">May</option>
                        <option value="6">June</option>
                        <option value="7">July</option>
                        <option value="8">August</option>
                        <option value="9">September</option>
                        <option value="10">October</option>
                        <option value="11">November</option>
                        <option value="12">December</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Day
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="31"
                        value={day_of_month}
                        onChange={(e) => setDayOfMonth(e.target.value)}
                        className="w-full px-3 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                      />
                    </div>
                  </div>
                )}

                {/* Tags Field */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Tags <span className="text-gray-400 font-normal">(optional)</span>
                  </label>
                  <div className="space-y-2">
                    {tags.length > 0 && (
                      <div className="flex flex-wrap gap-2 mb-2">
                        {tags.map((tag) => (
                          <span
                            key={tag}
                            className="inline-flex items-center gap-1 px-3 py-1 bg-orange-100 text-orange-700 rounded-full text-sm"
                          >
                            {tag}
                            <button
                              type="button"
                              onClick={() => setTags(tags.filter(t => t !== tag))}
                              className="hover:text-orange-900"
                            >
                              <X size={14} />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="relative">
                      <input
                        type="text"
                        value={tag_input}
                        onChange={(e) => {
                          const value = e.target.value
                          console.log('[Recurring] Tag input changed:', value)
                          
                          // Check if user typed a comma
                          if (value.includes(',')) {
                            // Split by comma and add all non-empty tags
                            const new_tags = value
                              .split(',')
                              .map(t => t.trim())
                              .filter(t => t.length > 0 && !tags.includes(t))
                            
                            if (new_tags.length > 0) {
                              console.log('[Recurring] Adding tags from comma-separated input:', new_tags)
                              setTags([...tags, ...new_tags])
                            }
                            
                            // Clear input after processing
                            setTagInput('')
                            setShowTagSuggestions(false)
                          } else {
                            setTagInput(value)
                            setShowTagSuggestions(value.length > 0)
                          }
                        }}
                        onKeyDown={(e) => {
                          console.log('[Recurring] Key pressed:', e.key, 'Input:', tag_input)
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            const trimmed = tag_input.trim()
                            console.log('[Recurring] Enter pressed, trimmed:', trimmed)
                            console.log('[Recurring] Current tags:', tags)
                            console.log('[Recurring] Already includes?', tags.includes(trimmed))
                            if (trimmed && !tags.includes(trimmed)) {
                              const new_tags = [...tags, trimmed]
                              console.log('[Recurring] Setting tags to:', new_tags)
                              setTags(new_tags)
                              setTagInput('')
                              setShowTagSuggestions(false)
                            } else {
                              console.log('[Recurring] Tag not added - empty or duplicate')
                            }
                          }
                        }}
                        onFocus={() => setShowTagSuggestions(tag_input.length > 0)}
                        onBlur={() => setTimeout(() => setShowTagSuggestions(false), 200)}
                        placeholder="Type tags separated by commas (e.g., streaming, monthly)"
                        className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500 focus:border-transparent"
                      />
                      {show_tag_suggestions && available_tags.filter(tag => 
                        tag.toLowerCase().includes(tag_input.toLowerCase()) && !tags.includes(tag)
                      ).length > 0 && (
                        <div className="absolute z-10 w-full mt-1 bg-white border border-gray-300 rounded-lg shadow-lg max-h-48 overflow-y-auto">
                          {available_tags.filter(tag => 
                            tag.toLowerCase().includes(tag_input.toLowerCase()) && !tags.includes(tag)
                          ).map((tag) => (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => {
                                setTags([...tags, tag])
                                setTagInput('')
                                setShowTagSuggestions(false)
                              }}
                              className="w-full text-left px-4 py-2 hover:bg-gray-100 text-sm"
                            >
                              {tag}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Start/End Dates */}
                <div className="space-y-3 p-4 bg-blue-50 border border-blue-200 rounded-lg">
                  <p className="text-sm font-medium text-gray-700">Optional: Set Start/End Dates</p>
                  
                  {/* Start Date */}
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      id="rec_has_start_date"
                      checked={has_start_date}
                      onChange={(e) => setHasStartDate(e.target.checked)}
                      className="mt-1 w-4 h-4 text-orange-600 rounded"
                    />
                    <div className="flex-1">
                      <label htmlFor="rec_has_start_date" className="text-sm text-gray-700 cursor-pointer">
                        <span className="font-medium">Start Date</span> - Expense begins on this date
                      </label>
                      {has_start_date && (
                        <input
                          type="date"
                          value={start_date}
                          onChange={(e) => setStartDate(e.target.value)}
                          className="mt-2 w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500"
                        />
                      )}
                    </div>
                  </div>

                  {/* End Date */}
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      id="rec_has_end_date"
                      checked={has_end_date}
                      onChange={(e) => setHasEndDate(e.target.checked)}
                      className="mt-1 w-4 h-4 text-orange-600 rounded"
                    />
                    <div className="flex-1">
                      <label htmlFor="rec_has_end_date" className="text-sm text-gray-700 cursor-pointer">
                        <span className="font-medium">End Date</span> - Expense expires/ends on this date
                      </label>
                      {has_end_date && (
                        <input
                          type="date"
                          value={end_date}
                          onChange={(e) => setEndDate(e.target.value)}
                          className="mt-2 w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500"
                        />
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      edit_recurring ? setEditRecurring(null) : setShowAddForm(false)
                      reset_form()
                    }}
                    className="flex-1 px-4 py-3 border border-gray-300 rounded-lg font-medium text-gray-700 hover:bg-gray-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="flex-1 bg-orange-600 text-white px-4 py-3 rounded-lg font-medium hover:bg-orange-700"
                  >
                    {edit_recurring ? 'Update' : 'Add'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Recurring List */}
        {recurring.length === 0 ? (
          <div className="text-center py-16 text-gray-500">
            <p className="text-lg mb-4">No recurring expenses yet.</p>
            <p>Add bills like rent, subscriptions, and utilities!</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {sorted_recurring.map((rec) => {
              const expired = is_recurring_expired(rec)
              return (
              <div
                key={rec.id}
                className={`bg-white rounded-lg p-6 border-2 ${
                  expired ? 'border-red-200 opacity-60' : 
                  rec.is_active ? 'border-gray-200' : 'border-gray-300 opacity-60'
                }`}
              >
                <div className="flex justify-between items-start mb-3">
                  <div className="flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold text-gray-800 text-lg">{rec.name}</h3>
                      {expired && (
                        <span className="px-2 py-0.5 bg-red-100 text-red-700 text-xs rounded-full">
                          Expired
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-1">
                      <div
                        className="w-3 h-3 rounded-full"
                        style={{ backgroundColor: rec.category.color }}
                      />
                      <span className="text-sm text-gray-600">{rec.category.name}</span>
                    </div>
                    {rec.start_date && (
                      <div className="text-xs text-gray-500 mt-1">
                        Start: {format(parse_local(rec.start_date), 'MMM d, yyyy')}
                      </div>
                    )}
                    {rec.end_date && (
                      <div className="text-xs text-gray-500">
                        End: {format(parse_local(rec.end_date), 'MMM d, yyyy')}
                      </div>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => start_edit(rec)}
                      className="text-blue-500 hover:text-blue-700 p-1"
                    >
                      <Edit2 size={18} />
                    </button>
                    <button
                      onClick={() => delete_recurring(rec.id)}
                      className="text-red-500 hover:text-red-700 p-1"
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                </div>

                <div className="text-3xl font-bold text-gray-800 mb-2">
                  ${parseFloat(rec.amount.toString()).toFixed(2)}
                </div>

                <div className="text-sm text-gray-600 mb-4">
                  {get_frequency_display(rec)}
                </div>

                {/* Tags Display */}
                {rec.tags && rec.tags.length > 0 && (
                  <div className="flex flex-wrap gap-2 mb-4">
                    {rec.tags.map((tag: string) => (
                      <span
                        key={tag}
                        className="px-2 py-1 bg-blue-100 text-blue-700 text-xs rounded-full"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}

                <button
                  onClick={() => toggle_active(rec.id, rec.is_active)}
                  className={`w-full flex items-center justify-center gap-2 py-2 px-4 rounded-lg font-medium transition ${
                    rec.is_active
                      ? 'bg-green-100 text-green-700 hover:bg-green-200'
                      : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  {rec.is_active ? (
                    <>
                      <ToggleRight size={20} />
                      Active
                    </>
                  ) : (
                    <>
                      <ToggleLeft size={20} />
                      Paused
                    </>
                  )}
                </button>
              </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
