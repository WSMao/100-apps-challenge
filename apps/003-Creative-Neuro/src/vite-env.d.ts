/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Supabase project URL (public). */
  readonly VITE_SUPABASE_URL?: string;
  /** Supabase publishable key `sb_publishable_...` (public; limited by Row Level Security). */
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
}
