// Pilot page settings. Daniel fills these in; Claude never writes a key here.
// The publishable (anon) key is meant to be public: every row is protected by
// row-level security in the database. Never put the secret (service_role) key here.
window.PILOT_CONFIG = {
  SUPABASE_URL: "https://seaxfyebgvmzroaxtgmv.supabase.co", // the project address (public by design)
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_pWCS0k7QwbsJ6l9MxyjMBw_CWmGzSsr",  // the "anon" / publishable key (Project Settings → API)
  PILOT_NAME: "Stella Duce",   // his pick, 26 Dec (D-610, D-617); was Travel Steward
  OPERATOR_NAME: "Daniel White",
  CONTACT: "danwhite503@gmail.com", // approved by Daniel for the public page, 9 Nov 2026
  CLAUDE_PLAN: "Max",               // read from his Claude billing page by Claude, 9 Nov
  CHATS_TRAINING: "aren't",          // training turned off by Claude at his word, 9 Nov (checked after reload)
  // A label starting "draft" shows the draft banner and refuses consent.
  // Set the approved label (e.g. "pilot-2026-11-v1") once the notice is approved.
  NOTICE_VERSION: "pilot-2026-12-v16",
  NOTICE_URL: "notice.html",
  MAPKIT_TOKEN: "eyJraWQiOiJMVzJMS1czV002IiwidHlwIjoiSldUIiwiYWxnIjoiRVMyNTYifQ.eyJpc3MiOiJaNkRUMjJIMlNNIiwiaWF0IjoxNzk3NjEwMjgxLCJvcmlnaW4iOiJkYW53aGl0ZTUwMy1jcmVhdGUuZ2l0aHViLmlvIiwic2NvcGUiOiJtYXBraXRfanMifQ.r_UGhF_QP6Q7Bkgssm22WDYjudtpAy5xqCFNyNbzitvfFwLCLiPDBTr8E0uRI9NNQmMmayrU_W0wOp0Acck2pw",
  STEWARD_LIVE: true 
};
