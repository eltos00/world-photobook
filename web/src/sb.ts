import { nativeSessionStorage } from './android/platform'
import { createClient } from '@supabase/supabase-js'

// 可用 .env 覆寫（見 .env.example）；預設值是正式站的公開網址與 publishable key（設計上可公開，權限由 RLS 與擁有者驗證控制）
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://zcxhasfeuyljlsasollv.supabase.co'
export const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_oHkA_NsYoG-MMujnxkpdVw_lxWwB-VE'
export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, storageKey: 'wp-auth', detectSessionInUrl: false, ...(nativeSessionStorage ? { storage: nativeSessionStorage } : {}) } })
