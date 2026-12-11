/* MKM App — Firebase config (shared by index.html and admin.html)
 *
 * Project: "MKM App" (mkm-app-19a0b) — created 2026-12-11, owner
 * thurakophyo96@gmail.com, Spark plan ($0). Values copied from the Firebase
 * console (Project settings > General > Your apps > "MKM Mini App").
 * Firestore + Authentication (Email/Password) are live; Cloud Storage is
 * NOT set up — Firebase now requires a Blaze billing account for Storage
 * on new projects (see ADMIN_PLAN.md §4). Until storage is decided, file
 * uploads in admin.html will fail with a clear error message.
 *
 * ဒီဖိုင်ထဲက apiKey ဟာ လျှို့ဝှက်ချက် မဟုတ်ပါ — ဘယ် Firebase project ကို
 * ဆက်သွယ်ရမလဲ ဆိုတာကိုသာ ပြောတာပါ။ တကယ့် လုံခြုံရေးက
 * Firestore / Storage Rules တွေက ထိန်းပါတယ်။
 * Password ကို ဒီဖိုင်ထဲမှာ ဘယ်တော့မှ မရေးပါနဲ့။
 */
window.MKM_FIREBASE_CONFIG = {
  apiKey: "AIzaSyDBrMVr8xA6PmiWS_sR6WJ9u3bzUcHnabg",
  authDomain: "mkm-app-19a0b.firebaseapp.com",
  projectId: "mkm-app-19a0b",
  storageBucket: "mkm-app-19a0b.firebasestorage.app",
  messagingSenderId: "676143828661",
  appId: "1:676143828661:web:8aa9f41d0ff88c75b8f8fc"
};

/* Admin အကောင့် email — ဒီ email နဲ့ ဝင်ထားသူသာ ပြင်/ဖျက်/တင် လုပ်နိုင်ပါတယ် */
window.MKM_ADMIN_EMAIL = "thurakophyo29@gmail.com";

/* Cloudinary — ဖိုင်သိမ်းတဲ့နေရာ (Firebase Storage အစား, Blaze မလိုပါ)
 * API Secret ကို ဒီဖိုင်ထဲ ဘယ်တော့မှ မရေးပါနဲ့။
 * နည်း (A) Signed Upload: signUrl = Cloudflare Worker URL (signature ထုတ်ပေးတဲ့နေရာ)
 * နည်း (B) Unsigned preset: uploadPreset = preset နာမည် (A သုံးရင် ဒါကို လွတ်ထားပါ)
 */
window.MKM_CLOUDINARY = {
  cloudName: "z7cepldr",
  signUrl: "https://mkm-sign.thurakophyo96.workers.dev/sign",
  uploadPreset: ""
};

/* Upload limits — Cloudinary free: MP3, JPG/PNG, PDF only (MP4 video တွေက YouTube Unlisted နဲ့) */
window.MKM_UPLOAD_LIMITS = {
  audioMB: 20,   /* MP3 */
  imageMB: 5,    /* JPG, PNG */
  fileMB: 10     /* PDF */
};
