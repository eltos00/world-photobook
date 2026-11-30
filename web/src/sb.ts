import { createClient } from '@supabase/supabase-js'

export const SUPABASE_URL = 'https://zcxhasfeuyljlsasollv.supabase.co'
export const SUPABASE_KEY = 'sb_publishable_oHkA_NsYoG-MMujnxkpdVw_lxWwB-VE'
export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, storageKey: 'wp-auth', detectSessionInUrl: false } })
