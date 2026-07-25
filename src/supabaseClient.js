import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

// A single shared client. `null` when env vars are missing so the UI can fall
// back to the labelled sample-data preview instead of crashing.
export const supabase = url && key ? createClient(url, key) : null
