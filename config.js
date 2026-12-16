// Fill these in from your Supabase project (Project Settings > API).
// The anon key is designed to be public: the database rules in supabase/schema.sql
// are what keep the data private. Never put the service_role key here.
window.UBI_CONFIG = {
  SUPABASE_URL: "https://oyefbrvdnfifxlqyyeju.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_ifbt5ZR7Itx_UHDwCUmqDg_xPKATBCS",
  // Public half of the key pair for heads-up notifications (safe to publish).
  // The private half lives only in Supabase as the VAPID_KEYS secret. Leave
  // empty to hide the "Notify me" button.
  VAPID_PUBLIC_KEY: "BOtwoF8Q0JcTef-pKpdZJOEtPHhOUlfNnLfZBTaWRZdigbmlFcDTyi-S1P79sOy_3K0JF6U_48BfdccuBW-XlAw",
};
