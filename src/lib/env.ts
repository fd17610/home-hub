import { createClient } from '@supabase/supabase-js';
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_KEY as string | undefined;
export const IS_DEMO_BUILD = import.meta.env.MODE === 'demo';
export const supabase = !IS_DEMO_BUILD && url && key ? createClient(url, key) : null;
export const SUPABASE_URL = url ?? '';
export const SUPABASE_KEY = key ?? '';
