// MKM Order Bot — Cloudflare Worker (Telegram webhook) v2.2 (2026-12-19)
// Secrets (dashboard မှာပဲ ထည့်ရန်, chat ထဲ မပို့ရ):
//   BOT_TOKEN     — @muslimkidsmyanmar_bot token (BotFather က)
//   OWNER_CHAT_ID — ကိုသူရ Telegram chat id (bot ကို /myid ပို့ပြီး သိနိုင်သည်)
// KV binding: ORDERS
//   state:<chatId>  — in-progress form state (TTL 7 days)
//   order:<orderId> — submitted order (no TTL)
//   config:services — admin-set price/payment/delivery; owner-approved default prices below, /setprice overrides
//
// v1 behaviour preserved: same /start menu labels, /myid, /setup, /check,
// age numeric 1–100 (Burmese digits accepted), photo privacy note, owner-only notification.
// v2 adds: per-service form flows, Back/Cancel/Skip, summary + Confirm/Edit,
// unique Order ID, KV order storage, admin commands + status management.
// v2.1 adds: inline status buttons. v2.2: owner-approved default prices, shown in menu/summary/confirmation.

const TYPES = ["🎂 မွေးနေ့အမှတ်တရ Video", "💖 နာမည်ပါ Personalized Video", "👨‍👩‍👧 မိသားစုအမှတ်တရ Video", "🌙 အစ္စလာမ့်ဆန်သော ကလေးပညာပေး Video", "🎁 အထူးလက်ဆောင် Video"];

const DEFAULT_PRICES = { [TYPES[0]]: "15,000 ကျပ်", [TYPES[1]]: "15,000 ကျပ်", [TYPES[2]]: "20,000 ကျပ်", [TYPES[3]]: "20,000 ကျပ်", [TYPES[4]]: "15,000 ကျပ်" };

const BTN_BACK = "⬅️ နောက်သို့";
const BTN_CANCEL = "❌ Order ပယ်ဖျက်ရန်";
const BTN_SKIP = "⏭️ ကျော်ရန်";
const BTN_PHOTO_DONE = "✅ ဓာတ်ပုံ ပို့ပြီးပြီ";
const BTN_CONFIRM = "✅ Confirm Order";
const BTN_EDIT = "✏️ ပြင်ဆင်ရန်";
const BTN_CONTINUE = "▶️ ဆက်ဖြည့်မယ်";
const BTN_RESTART = "🔄 အစက ပြန်စမယ်";

const STATUSES = ["Pending", "Confirmed", "In Progress", "Completed", "Cancelled"];
const STATUS_MM = { "Pending": "စောင့်ဆိုင်းဆဲ (Pending)", "Confirmed": "အတည်ပြုပြီး (Confirmed)", "In Progress": "ပြုလုပ်နေဆဲ (In Progress)", "Completed": "ပြီးစီးပြီး (Completed)", "Cancelled": "ပယ်ဖျက်ပြီး (Cancelled)" };

// Field: {key, label, q, type: text|age|number|choice|photo, options?, required}
// required=false => Skip button shown. Photo fields accept multiple photos / video / document references.
const FLOWS = {
  [TYPES[0]]: [
    { key: "name", label: "မွေးနေ့ရှင်ရဲ့ အမည်", q: "မွေးနေ့ရှင်ရဲ့ အမည် ရိုက်ပို့ပေးပါ။", type: "text", required: true },
    { key: "age", label: "အသက်ဘယ်နှစ်နှစ်ပြည့်မလဲ", q: "အသက်ဘယ်နှစ်နှစ်ပြည့်မှာလဲ။ ကိန်းဂဏန်းနဲ့ ပို့ပေးပါ။ ဥပမာ — 5", type: "age", required: true },
    { key: "birthday_date", label: "မွေးနေ့ကျင်းပမယ့် ရက်စွဲ", q: "မွေးနေ့ကျင်းပမယ့် ရက်စွဲ ပို့ပေးပါ။", type: "text", required: true },
    { key: "video_type", label: "Video အမျိုးအစား", q: "Video အမျိုးအစား ရွေးပေးပါ —", type: "choice", options: ["ချစ်စရာ", "ပျော်ရွှင်ဖွယ်", "အမှတ်တရ", "Islamic Style"], required: true },
    { key: "photos", label: "Video ထဲမှာ ထည့်ချင်တဲ့ ဓာတ်ပုံများ", q: "Video ထဲမှာ ထည့်ချင်တဲ့ ဓာတ်ပုံများ ပို့ပေးပါ။ တစ်ပုံထက်မက ပို့နိုင်ပါတယ်။ ပို့ပြီးရင် \"✅ ဓာတ်ပုံ ပို့ပြီးပြီ\" ကို နှိပ်ပါ။\n(ပုံကို Video အတွက်ပဲ သုံးပါမည်၊ ခွင့်ပြုချက်မရှိဘဲ ဘယ်မှာမှ မတင်ပါ။)", type: "photo", required: false },
    { key: "wish", label: "မွေးနေ့ရှင်အတွက် ဆုတောင်းစာသား", q: "မွေးနေ့ရှင်အတွက် ဆုတောင်းစာသား ရိုက်ပို့ပေးပါ။", type: "text", required: false },
    { key: "extra", label: "Video ထဲမှာ ပါဝင်စေချင်တဲ့ အခြားအကြောင်းအရာ", q: "Video ထဲမှာ ပါဝင်စေချင်တဲ့ အခြားအကြောင်းအရာ ရှိရင် ရိုက်ပို့ပေးပါ။", type: "text", required: false },
    { key: "duration", label: "Video ကြာချိန်", q: "Video ကြာချိန် ရွေးပေးပါ —", type: "choice", options: ["30 sec", "60 sec", "အခြား"], required: true },
    { key: "need_date", label: "Video လိုအပ်မယ့် ရက်", q: "Video လိုအပ်မယ့် ရက် ပို့ပေးပါ။", type: "text", required: true },
    { key: "contact", label: "ဆက်သွယ်ရန် Viber သို့မဟုတ် Telegram", q: "ဆက်သွယ်ရန် Viber သို့မဟုတ် Telegram ပို့ပေးပါ။", type: "text", required: true },
  ],
  [TYPES[1]]: [
    { key: "name", label: "Video ပြုလုပ်ပေးရမယ့်သူရဲ့ အမည်", q: "Video ပြုလုပ်ပေးရမယ့်သူရဲ့ အမည် ရိုက်ပို့ပေးပါ။", type: "text", required: true },
    { key: "age", label: "အသက်", q: "အသက် ကိန်းဂဏန်းနဲ့ ပို့ပေးပါ။ ဥပမာ — 5", type: "age", required: true },
    { key: "for_whom", label: "ဘယ်သူ့အတွက် ပြုလုပ်မှာလဲ", q: "ဘယ်သူ့အတွက် ပြုလုပ်မှာလဲ။ ရွေးပေးပါ —", type: "choice", options: ["သား", "သမီး", "ဇနီး", "ခင်ပွန်း", "သူငယ်ချင်း", "အခြား"], required: true },
    { key: "purpose", label: "Video ပြုလုပ်ရတဲ့ ရည်ရွယ်ချက်", q: "Video ပြုလုပ်ရတဲ့ ရည်ရွယ်ချက် ရိုက်ပို့ပေးပါ။", type: "text", required: true },
    { key: "story", label: "ဘယ်လိုဇာတ်လမ်းမျိုး လိုချင်လဲ", q: "ဘယ်လိုဇာတ်လမ်းမျိုး လိုချင်လဲ။ ရိုက်ပို့ပေးပါ။", type: "text", required: false },
    { key: "names", label: "Video ထဲမှာ ပါဝင်စေချင်တဲ့ နာမည်များ", q: "Video ထဲမှာ ပါဝင်စေချင်တဲ့ နာမည်များ ရိုက်ပို့ပေးပါ။", type: "text", required: false },
    { key: "photos", label: "ထည့်သွင်းလိုတဲ့ ဓာတ်ပုံများ", q: "ထည့်သွင်းလိုတဲ့ ဓာတ်ပုံများ ပို့ပေးပါ။ တစ်ပုံထက်မက ပို့နိုင်ပါတယ်။ ပို့ပြီးရင် \"✅ ဓာတ်ပုံ ပို့ပြီးပြီ\" ကို နှိပ်ပါ။\n(ပုံကို Video အတွက်ပဲ သုံးပါမည်၊ ခွင့်ပြုချက်မရှိဘဲ ဘယ်မှာမှ မတင်ပါ။)", type: "photo", required: false },
    { key: "message", label: "ကိုယ်ပိုင်ဆုတောင်းစာသား သို့မဟုတ် Message", q: "ကိုယ်ပိုင်ဆုတောင်းစာသား သို့မဟုတ် Message ရိုက်ပို့ပေးပါ။", type: "text", required: false },
    { key: "style", label: "Video Style", q: "Video Style ရိုက်ပို့ပေးပါ။ ဥပမာ — ချစ်စရာ၊ ပျော်ရွှင်ဖွယ်၊ အမှတ်တရ၊ Islamic Style", type: "text", required: false },
    { key: "need_date", label: "Video လိုအပ်မယ့် ရက်", q: "Video လိုအပ်မယ့် ရက် ပို့ပေးပါ။", type: "text", required: true },
    { key: "contact", label: "ဆက်သွယ်ရန်", q: "ဆက်သွယ်ရန် Viber သို့မဟုတ် Telegram ပို့ပေးပါ။", type: "text", required: true },
  ],
  [TYPES[2]]: [
    { key: "topic", label: "Video ပြုလုပ်မယ့် အကြောင်းအရာ", q: "Video ပြုလုပ်မယ့် အကြောင်းအရာ ရွေးပေးပါ —", type: "choice", options: ["မိသားစုအမှတ်တရ", "မိဘများအတွက်", "မင်္ဂလာနှစ်ပတ်လည်", "မိသားစုခရီး", "အခြား"], required: true },
    { key: "members", label: "မိသားစုဝင်များ၏ အမည်", q: "မိသားစုဝင်များ၏ အမည် ရိုက်ပို့ပေးပါ။", type: "text", required: true },
    { key: "people_count", label: "Video ထဲမှာ ပါဝင်မယ့် လူဦးရေ", q: "Video ထဲမှာ ပါဝင်မယ့် လူဦးရေ ကိန်းဂဏန်းနဲ့ ပို့ပေးပါ။", type: "number", required: true },
    { key: "photos", label: "မိသားစုဝင်များရဲ့ ဓာတ်ပုံများ", q: "မိသားစုဝင်များရဲ့ ဓာတ်ပုံများ ပို့ပေးပါ။ တစ်ပုံထက်မက ပို့နိုင်ပါတယ်။ ပို့ပြီးရင် \"✅ ဓာတ်ပုံ ပို့ပြီးပြီ\" ကို နှိပ်ပါ။\n(ပုံကို Video အတွက်ပဲ သုံးပါမည်၊ ခွင့်ပြုချက်မရှိဘဲ ဘယ်မှာမှ မတင်ပါ။)", type: "photo", required: false },
    { key: "memory", label: "အမှတ်တရဖြစ်စေချင်တဲ့ အကြောင်းအရာ", q: "အမှတ်တရဖြစ်စေချင်တဲ့ အကြောင်းအရာ ရိုက်ပို့ပေးပါ။", type: "text", required: false },
    { key: "text_in_video", label: "Video ထဲမှာ ပါဝင်စေချင်တဲ့ စာသား", q: "Video ထဲမှာ ပါဝင်စေချင်တဲ့ စာသား ရိုက်ပို့ပေးပါ။", type: "text", required: false },
    { key: "style", label: "Video Style", q: "Video Style ရွေးပေးပါ —", type: "choice", options: ["နွေးထွေး", "ဝမ်းသာပျော်ရွှင်", "စိတ်လှုပ်ရှားဖွယ်", "အမှတ်တရ"], required: true },
    { key: "duration", label: "Video ကြာချိန်", q: "Video ကြာချိန် ရွေးပေးပါ —", type: "choice", options: ["30 sec", "60 sec", "အခြား"], required: true },
    { key: "need_date", label: "လိုအပ်မယ့် ရက်", q: "လိုအပ်မယ့် ရက် ပို့ပေးပါ။", type: "text", required: true },
    { key: "contact", label: "ဆက်သွယ်ရန်", q: "ဆက်သွယ်ရန် Viber သို့မဟုတ် Telegram ပို့ပေးပါ။", type: "text", required: true },
  ],
  [TYPES[3]]: [
    { key: "lesson_type", label: "Video သင်ခန်းစာ အမျိုးအစား", q: "Video သင်ခန်းစာ အမျိုးအစား ရွေးပေးပါ —", type: "choice", options: ["Dua", "အစ္စလာမ့်အကျင့်စာရိတ္တ", "ပုံပြင်", "အစားအသောက်စည်းကမ်း", "မိဘကိုရိုသေခြင်း", "အခြား"], required: true },
    { key: "age_range", label: "ကလေးအသက်အရွယ်", q: "ကလေးအသက်အရွယ် ပို့ပေးပါ။ ဥပမာ — ၃–၅ နှစ်", type: "text", required: true },
    { key: "lesson", label: "Video ရဲ့ အဓိကသင်ခန်းစာ", q: "Video ရဲ့ အဓိကသင်ခန်းစာ ရိုက်ပို့ပေးပါ။\n(Islamic အကြောင်းအရာ တိကျမှန်ကန်စေရန် သင်ခန်းစာအကြောင်းအရာ သို့မဟုတ် အတည်ပြုထားတဲ့ အချက်အလက်များ ရှိရင် ဒီမှာ ထည့်ပို့ပေးပါ။)", type: "text", required: true },
    { key: "characters", label: "ဇာတ်လမ်းထဲမှာ ပါဝင်မယ့် Character များ", q: "ဇာတ်လမ်းထဲမှာ ပါဝင်မယ့် Character များ ရိုက်ပို့ပေးပါ။", type: "text", required: false },
    { key: "include_name", label: "ကလေးအမည်ကို ထည့်သွင်းလိုပါသလား", q: "ကလေးအမည်ကို ထည့်သွင်းလိုပါသလား။ ရွေးပေးပါ —", type: "choice", options: ["ထည့်မယ်", "မထည့်ဘူး"], required: true },
    { key: "dialogue", label: "Video ထဲမှာ ပါဝင်စေချင်တဲ့ မြန်မာစကားပြော Dialogue", q: "Video ထဲမှာ ပါဝင်စေချင်တဲ့ မြန်မာစကားပြော Dialogue ရှိရင် ရိုက်ပို့ပေးပါ။", type: "text", required: false },
    { key: "language", label: "Arabic / မြန်မာဘာသာ လိုအပ်ချက်", q: "Arabic / မြန်မာဘာသာ လိုအပ်ချက် ရွေးပေးပါ —", type: "choice", options: ["မြန်မာဘာသာ", "Arabic + မြန်မာ", "Arabic"], required: true },
    { key: "duration", label: "Video ကြာချိန်", q: "Video ကြာချိန် ရွေးပေးပါ —", type: "choice", options: ["30 sec", "60 sec", "အခြား"], required: true },
    { key: "need_date", label: "လိုအပ်မယ့် ရက်", q: "လိုအပ်မယ့် ရက် ပို့ပေးပါ။", type: "text", required: true },
    { key: "contact", label: "ဆက်သွယ်ရန်", q: "ဆက်သွယ်ရန် Viber သို့မဟုတ် Telegram ပို့ပေးပါ။", type: "text", required: true },
  ],
  [TYPES[4]]: [
    { key: "giver", label: "လက်ဆောင်ပေးမယ့်သူရဲ့ အမည်", q: "လက်ဆောင်ပေးမယ့်သူရဲ့ အမည် ရိုက်ပို့ပေးပါ။", type: "text", required: true },
    { key: "receiver", label: "လက်ဆောင်လက်ခံမယ့်သူရဲ့ အမည်", q: "လက်ဆောင်လက်ခံမယ့်သူရဲ့ အမည် ရိုက်ပို့ပေးပါ။", type: "text", required: true },
    { key: "relation", label: "ဘယ်သူနဲ့ ဘယ်လိုဆက်နွယ်မှုရှိလဲ", q: "ဘယ်သူနဲ့ ဘယ်လိုဆက်နွယ်မှုရှိလဲ။ ရိုက်ပို့ပေးပါ။", type: "text", required: true },
    { key: "occasion", label: "ဘယ်အခါအတွက် လက်ဆောင်ပေးမှာလဲ", q: "ဘယ်အခါအတွက် လက်ဆောင်ပေးမှာလဲ။ ရွေးပေးပါ —", type: "choice", options: ["မွေးနေ့", "မင်္ဂလာနှစ်ပတ်လည်", "ကျေးဇူးတင်ခြင်း", "ချစ်ခြင်း", "အခြား"], required: true },
    { key: "memory", label: "Video ထဲမှာ ပါဝင်စေချင်တဲ့ အမှတ်တရအကြောင်းအရာ", q: "Video ထဲမှာ ပါဝင်စေချင်တဲ့ အမှတ်တရအကြောင်းအရာ ရိုက်ပို့ပေးပါ။", type: "text", required: false },
    { key: "photos", label: "ဓာတ်ပုံများ", q: "ဓာတ်ပုံများ ပို့ပေးပါ။ တစ်ပုံထက်မက ပို့နိုင်ပါတယ်။ ပို့ပြီးရင် \"✅ ဓာတ်ပုံ ပို့ပြီးပြီ\" ကို နှိပ်ပါ။\n(ပုံကို Video အတွက်ပဲ သုံးပါမည်၊ ခွင့်ပြုချက်မရှိဘဲ ဘယ်မှာမှ မတင်ပါ။)", type: "photo", required: false },
    { key: "message", label: "ကိုယ်ပိုင် Message", q: "ကိုယ်ပိုင် Message ရိုက်ပို့ပေးပါ။", type: "text", required: false },
    { key: "style", label: "Video Style", q: "Video Style ရိုက်ပို့ပေးပါ။ ဥပမာ — ချစ်စရာ၊ ပျော်ရွှင်ဖွယ်၊ အမှတ်တရ", type: "text", required: false },
    { key: "duration", label: "Video ကြာချိန်", q: "Video ကြာချိန် ရွေးပေးပါ —", type: "choice", options: ["30 sec", "60 sec", "အခြား"], required: true },
    { key: "need_date", label: "Video လိုအပ်မယ့် ရက်", q: "Video လိုအပ်မယ့် ရက် ပို့ပေးပါ။", type: "text", required: true },
    { key: "contact", label: "ဆက်သွယ်ရန်", q: "ဆက်သွယ်ရန် Viber သို့မဟုတ် Telegram ပို့ပေးပါ။", type: "text", required: true },
  ],
};

async function tg(env, method, body) {
  const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return r.json();
}

function send(env, chatId, text, keyboard) {
  const body = { chat_id: chatId, text };
  body.reply_markup = keyboard ? { keyboard, resize_keyboard: true, one_time_keyboard: false } : { remove_keyboard: true };
  return tg(env, "sendMessage", body);
}

const STATUS_CODES = { "Confirmed": "C", "In Progress": "IP", "Completed": "D", "Cancelled": "X" };
const CODE_STATUSES = { "C": "Confirmed", "IP": "In Progress", "D": "Completed", "X": "Cancelled" };
const STATUS_BTN = { "Confirmed": "✅ Confirmed", "In Progress": "🔄 In Progress", "Completed": "🎉 Completed", "Cancelled": "❌ Cancelled" };

function statusKeyboard(orderId) {
  const b = st => ({ text: STATUS_BTN[st], callback_data: `st:${orderId}:${STATUS_CODES[st]}` });
  return { inline_keyboard: [[b("Confirmed"), b("In Progress")], [b("Completed"), b("Cancelled")]] };
}

function sendInline(env, chatId, text, orderId) {
  return tg(env, "sendMessage", { chat_id: chatId, text, reply_markup: statusKeyboard(orderId) });
}

async function applyStatus(env, order, newStatus) {
  order.status = newStatus;
  order.history = order.history || [];
  order.history.push({ status: newStatus, at: new Date().toISOString() });
  await env.ORDERS.put("order:" + order.id, JSON.stringify(order));
  await send(env, order.customer_chat, `🤲 Muslim Kids Myanmar\n• Order ID: ${order.id}\n• အမျိုးအစား: ${order.service}\n• အခြေအနေ: ${STATUS_MM[newStatus]}`);
}

const STATE_TTL = 604800; // 7 days
const menuKeyboard = () => TYPES.map(t => [{ text: t }]);
const toLatinDigits = s => s.replace(/[၀-၉]/g, c => "၀၁၂၃၄၅၆၇၈၉".indexOf(c));

function fieldKeyboard(field) {
  const rows = [];
  if (field.type === "choice") field.options.forEach(o => rows.push([{ text: o }]));
  if (field.type === "photo") rows.push([{ text: BTN_PHOTO_DONE }]);
  const ctrl = [{ text: BTN_BACK }];
  if (!field.required) ctrl.push({ text: BTN_SKIP });
  ctrl.push({ text: BTN_CANCEL });
  rows.push(ctrl);
  return rows;
}

async function saveState(env, key, state) {
  await env.ORDERS.put(key, JSON.stringify(state), { expirationTtl: STATE_TTL });
}

async function askField(env, chatId, state) {
  const field = FLOWS[state.data.type][state.idx];
  const total = FLOWS[state.data.type].length;
  await send(env, chatId, `(${state.idx + 1}/${total}) ${field.q}`, fieldKeyboard(field));
}

function summaryText(state) {
  const fields = FLOWS[state.data.type];
  let out = `📋 Order Summary\n• အမျိုးအစား: ${state.data.type}\n`;
  fields.forEach((f, i) => {
    let v = state.data[f.key];
    if (f.type === "photo") v = Array.isArray(v) && v.length ? `ဓာတ်ပုံ ${v.length} ပုံ` : "—";
    out += `${i + 1}. ${f.label}: ${v || "—"}\n`;
  });
  return out;
}

async function showSummary(env, chatId, state) {
  state.step = "summary";
  const cfg = configLines(await getConfig(env), state.data.type);
  await send(env, chatId, summaryText(state) + `• ဈေးနှုန်း: ${cfg.price}\n\nအချက်အလက်များ မှန်ကန်ပါသလား?`,
    [[{ text: BTN_CONFIRM }], [{ text: BTN_EDIT }], [{ text: BTN_CANCEL }]]);
}

async function getConfig(env) {
  try { return JSON.parse(await env.ORDERS.get("config:services")) || {}; } catch { return {}; }
}

function configLines(cfg, type) {
  const c = cfg[type] || {};
  return {
    price: c.price || DEFAULT_PRICES[type] || "မကြာမီ ပြန်လည်အကြောင်းကြားပေးပါမည်",
    payment: c.payment || "မကြာမီ ပြန်လည်အကြောင်းကြားပေးပါမည်",
    delivery: c.delivery || "မကြာမီ ပြန်လည်အကြောင်းကြားပေးပါမည်",
  };
}

async function submitOrder(env, chatId, state, msg) {
  const now = new Date();
  const ymd = now.toISOString().slice(0, 10).replace(/-/g, "");
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  const orderId = `MKM-${ymd}-${rand}`;
  const order = {
    id: orderId, status: "Pending", service: state.data.type,
    data: state.data, customer_chat: chatId,
    customer: { first_name: msg.from?.first_name || "", username: msg.from?.username || "" },
    created_at: now.toISOString(), history: [{ status: "Pending", at: now.toISOString() }],
  };
  await env.ORDERS.put("order:" + orderId, JSON.stringify(order));
  const cfg = configLines(await getConfig(env), state.data.type);
  await send(env, chatId,
    `ကျေးဇူးတင်ပါတယ် 🤲\n\nမှာယူမှု လက်ခံရရှိပါပြီ။\n• Order ID: ${orderId}\n• အမျိုးအစား: ${state.data.type}\n• အခြေအနေ: ${STATUS_MM["Pending"]}\n• ဈေးနှုန်း: ${cfg.price}\n• ငွေပေးချေမှု: ${cfg.payment}\n• ကြာချိန်: ${cfg.delivery}\n\nအတည်ပြုပြီးရင် ပြန်လည်အကြောင်းကြားပေးပါမည်။`);
  if (env.OWNER_CHAT_ID) {
    await sendInline(env, env.OWNER_CHAT_ID,
      `🆕 Order အသစ် — ${orderId}\n${summaryText(state)}• Customer chat: ${chatId}` +
      (order.customer.username ? `\n• Customer: @${order.customer.username}` : "") +
      `\n• အခြေအနေ: ${STATUS_MM["Pending"]}\n\nStatus ပြောင်းရန် အောက်ကခလုတ် နှိပ်ပါ —`, orderId);
    const photos = state.data.photos || [];
    for (const p of photos) {
      if (p.kind === "photo") await tg(env, "sendPhoto", { chat_id: env.OWNER_CHAT_ID, photo: p.file_id, caption: orderId });
      else if (p.kind === "video") await tg(env, "sendVideo", { chat_id: env.OWNER_CHAT_ID, video: p.file_id, caption: orderId });
      else await tg(env, "sendDocument", { chat_id: env.OWNER_CHAT_ID, document: p.file_id, caption: orderId });
    }
  }
  return orderId;
}

async function handleAdmin(env, chatId, text) {
  const parts = text.split(/\s+/);
  const cmd = parts[0].toLowerCase();
  if (cmd === "/help_admin") {
    await send(env, chatId,
      "Admin commands:\n/orders — နောက်ဆုံး order ၂၀\n/orders Pending|Confirmed|\"In Progress\"|Completed|Cancelled — status အလိုက်\n/order <OrderID> — အသေးစိတ်\nStatus ခလုတ်နှိပ်ရုံနဲ့ ပြောင်းနိုင်ပါတယ် (notification / /order / /orders မှာ)\n/status <OrderID> <Status> — manual status ပြောင်း\n/config — ဈေးနှုန်း/ငွေချေ/ကြာချိန် setting ကြည့်\n/setprice <1-5> <စာသား>\n/setpayment <1-5> <စာသား>\n/setdelivery <1-5> <စာသား>\n(1=မွေးနေ့ 2=Personalized 3=မိသားစု 4=Islamic 5=လက်ဆောင်)");
    return true;
  }
  if (cmd === "/orders") {
    const filter = text.slice("/orders".length).trim();
    const list = await env.ORDERS.list({ prefix: "order:" });
    let orders = [];
    for (const k of list.keys) {
      try { const o = JSON.parse(await env.ORDERS.get(k.name)); if (o) orders.push(o); } catch {}
    }
    orders.sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
    if (filter) orders = orders.filter(o => o.status.toLowerCase() === filter.toLowerCase());
    orders = orders.slice(0, 20);
    if (!orders.length) { await send(env, chatId, "Order မရှိသေးပါ။"); return true; }
    for (const o of orders) {
      await sendInline(env, chatId, `${o.id}\n• အခြေအနေ: ${STATUS_MM[o.status] || o.status}\n• ${o.service}\n• ${(o.created_at || "").slice(0, 10)}`, o.id);
    }
    return true;
  }
  if (cmd === "/order" && parts[1]) {
    let o = null;
    try { o = JSON.parse(await env.ORDERS.get("order:" + parts[1])); } catch {}
    if (!o) { await send(env, chatId, "Order မတွေ့ပါ: " + parts[1]); return true; }
    await sendInline(env, chatId, `${o.id}\n• အခြေအနေ: ${STATUS_MM[o.status] || o.status}\n• Customer chat: ${o.customer_chat}\n` +
      summaryText({ data: { type: o.service, ...o.data } }), o.id);
    return true;
  }
  if (cmd === "/status" && parts[1]) {
    const newStatus = STATUSES.find(s => s.toLowerCase() === parts.slice(2).join(" ").toLowerCase());
    if (!newStatus) { await send(env, chatId, "Status မှားနေပါတယ်။ ရွေးရန်: " + STATUSES.join(" / ")); return true; }
    let o = null;
    try { o = JSON.parse(await env.ORDERS.get("order:" + parts[1])); } catch {}
    if (!o) { await send(env, chatId, "Order မတွေ့ပါ: " + parts[1]); return true; }
    await applyStatus(env, o, newStatus);
    await send(env, chatId, `✅ ${o.id} → ${STATUS_MM[newStatus]}`);
    return true;
  }
  if (cmd === "/config") {
    const cfg = await getConfig(env);
    await send(env, chatId, TYPES.map((t, i) => {
      const c = configLines(cfg, t);
      return `${i + 1}. ${t}\n   ဈေးနှုန်း: ${c.price}\n   ငွေပေးချေမှု: ${c.payment}\n   ကြာချိန်: ${c.delivery}`;
    }).join("\n"));
    return true;
  }
  const setMap = { "/setprice": "price", "/setpayment": "payment", "/setdelivery": "delivery" };
  if (setMap[cmd]) {
    const idx = parseInt(parts[1], 10) - 1;
    const value = parts.slice(2).join(" ").trim();
    if (!(idx >= 0 && idx < TYPES.length) || !value) { await send(env, chatId, `အသုံးပြုပုံ: ${cmd} <1-5> <စာသား>`); return true; }
    const cfg = await getConfig(env);
    cfg[TYPES[idx]] = cfg[TYPES[idx]] || {};
    cfg[TYPES[idx]][setMap[cmd]] = value;
    await env.ORDERS.put("config:services", JSON.stringify(cfg));
    await send(env, chatId, `✅ ${TYPES[idx]} — ${setMap[cmd]}: ${value}`);
    return true;
  }
  return false;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/setup") {
      const r = await tg(env, "setWebhook", { url: url.origin + "/" });
      return new Response(JSON.stringify(r), { headers: { "Content-Type": "application/json" } });
    }
    if (url.pathname === "/check") {
      const r = await tg(env, "getWebhookInfo", {});
      return new Response(JSON.stringify(r), { headers: { "Content-Type": "application/json" } });
    }
    if (req.method !== "POST") return new Response("MKM Order Bot OK");
    let update;
    try { update = await req.json(); } catch { return new Response("ok"); }
    if (update.callback_query) {
      const cq = update.callback_query;
      const answer = text => tg(env, "answerCallbackQuery", { callback_query_id: cq.id, text, show_alert: false });
      const isOwnerCb = env.OWNER_CHAT_ID && String(cq.from?.id) === String(env.OWNER_CHAT_ID);
      if (!isOwnerCb) { await answer("Admin သာ သုံးနိုင်ပါတယ်။"); return new Response("ok"); }
      const m = String(cq.data || "").match(/^st:(MKM-\d{8}-[A-Z0-9]+):(C|IP|D|X)$/);
      if (!m) { await answer("မသိတဲ့ ခလုတ်ပါ။"); return new Response("ok"); }
      let o = null;
      try { o = JSON.parse(await env.ORDERS.get("order:" + m[1])); } catch {}
      if (!o) { await answer("Order မတွေ့ပါ: " + m[1]); return new Response("ok"); }
      const newStatus = CODE_STATUSES[m[2]];
      if (o.status === newStatus) { await answer(`လက်ရှိ ${newStatus} ဖြစ်ပြီးသားပါ။`); return new Response("ok"); }
      await applyStatus(env, o, newStatus);
      await answer(`✅ ${o.id} → ${newStatus}`);
      const cm = cq.message;
      if (cm && cm.chat && cm.message_id && cm.text) {
        let t = cm.text.replace(/• အခြေအနေ: .*/, `• အခြေအနေ: ${STATUS_MM[newStatus]}`);
        if (t === cm.text) t += `\n• အခြေအနေ: ${STATUS_MM[newStatus]}`;
        await tg(env, "editMessageText", { chat_id: cm.chat.id, message_id: cm.message_id, text: t, reply_markup: statusKeyboard(o.id) });
      }
      return new Response("ok");
    }
    const msg = update.message;
    if (!msg || !msg.chat) return new Response("ok");
    const chatId = msg.chat.id;
    const text = (msg.text || "").trim();
    const key = "state:" + chatId;
    let state = null;
    try { state = JSON.parse(await env.ORDERS.get(key)); } catch {}

    if (text === "/myid") {
      await send(env, chatId, "Chat ID: " + chatId);
      return new Response("ok");
    }

    const isOwner = env.OWNER_CHAT_ID && String(chatId) === String(env.OWNER_CHAT_ID);
    if (isOwner && text.startsWith("/") && text.split(/\s+/)[0] !== "/start" && text !== "/order") {
      if (await handleAdmin(env, chatId, text)) return new Response("ok");
    }

    const startMenu = async () => {
      await saveState(env, key, { step: "type", idx: 0, data: {} });
      const cfg = await getConfig(env);
      const priceList = TYPES.map(t => `${t} — ${configLines(cfg, t).price}`).join("\n");
      await send(env, chatId,
        "မင်္ဂလာပါ 🤲 Muslim Kids Myanmar မှ ကြိုဆိုပါတယ်။\n\nဈေးနှုန်းများ —\n" + priceList + "\n\nအမှတ်တရ Video မှာယူရန် အမျိုးအစား ရွေးပေးပါ —",
        menuKeyboard());
    };

    if (text === "/cancel") {
      await env.ORDERS.delete(key);
      await send(env, chatId, "Order ပယ်ဖျက်ပြီးပါပြီ။ ပြန်မှာယူချင်ရင် /start နှိပ်ပါ။");
      return new Response("ok");
    }

    if (text === "/start" || text === "/order") {
      if (state && state.step !== "type" && state.data && state.data.type) {
        state.resumeFrom = state.step;
        state.step = "resume";
        await saveState(env, key, state);
        await send(env, chatId,
          `ဖြည့်နေဆဲ Order ရှိပါတယ် — ${state.data.type}\nဆက်ဖြည့်မလား၊ အစက ပြန်စမလား?`,
          [[{ text: BTN_CONTINUE }], [{ text: BTN_RESTART }], [{ text: BTN_CANCEL }]]);
      } else {
        await startMenu();
      }
      return new Response("ok");
    }

    if (!state) { await startMenu(); return new Response("ok"); }

    if (text === BTN_CANCEL) {
      await env.ORDERS.delete(key);
      await send(env, chatId, "Order ပယ်ဖျက်ပြီးပါပြီ။ ပြန်မှာယူချင်ရင် /start နှိပ်ပါ။");
      return new Response("ok");
    }

    if (state.step === "resume") {
      if (text === BTN_RESTART) { await startMenu(); return new Response("ok"); }
      if (text === BTN_CONTINUE) {
        if (state.returnToSummary || state.resumeFrom === "summary" || state.resumeFrom === "edit_pick") { state.returnToSummary = false; await showSummary(env, chatId, state); await saveState(env, key, state); }
        else { state.step = "form"; await saveState(env, key, state); await askField(env, chatId, state); }
        return new Response("ok");
      }
      await send(env, chatId, "ဆက်ဖြည့်မလား၊ အစက ပြန်စမလား? ရွေးပေးပါ —",
        [[{ text: BTN_CONTINUE }], [{ text: BTN_RESTART }], [{ text: BTN_CANCEL }]]);
      return new Response("ok");
    }

    if (state.step === "type") {
      if (!TYPES.includes(text)) {
        await send(env, chatId, "အမျိုးအစား button ကို နှိပ်ပြီး ရွေးပေးပါ —", menuKeyboard());
        return new Response("ok");
      }
      state.data = { type: text };
      state.idx = 0;
      state.step = "form";
      state.returnToSummary = false;
      await saveState(env, key, state);
      await askField(env, chatId, state);
      return new Response("ok");
    }

    const fields = FLOWS[state.data.type];
    if (!fields) { await startMenu(); return new Response("ok"); }

    if (state.step === "summary") {
      if (text === BTN_CONFIRM) {
        await env.ORDERS.delete(key);
        await submitOrder(env, chatId, state, msg);
        return new Response("ok");
      }
      if (text === BTN_EDIT) {
        state.step = "edit_pick";
        await saveState(env, key, state);
        await send(env, chatId, "ပြင်ချင်တဲ့ အချက်ကို ရွေးပေးပါ —",
          [...fields.map((f, i) => [{ text: `✏️ ${i + 1}. ${f.label}` }]), [{ text: BTN_BACK }], [{ text: BTN_CANCEL }]]);
        return new Response("ok");
      }
      await showSummary(env, chatId, state);
      await saveState(env, key, state);
      return new Response("ok");
    }

    if (state.step === "edit_pick") {
      if (text === BTN_BACK) { await showSummary(env, chatId, state); await saveState(env, key, state); return new Response("ok"); }
      const m = text.match(/^✏️ (\d+)\./);
      const i = m ? parseInt(m[1], 10) - 1 : -1;
      if (!(i >= 0 && i < fields.length)) {
        await send(env, chatId, "ပြင်ချင်တဲ့ အချက်ကို button နှိပ်ပြီး ရွေးပေးပါ —",
          [...fields.map((f, j) => [{ text: `✏️ ${j + 1}. ${f.label}` }]), [{ text: BTN_BACK }], [{ text: BTN_CANCEL }]]);
        return new Response("ok");
      }
      state.idx = i;
      state.step = "form";
      state.returnToSummary = true;
      if (fields[i].type === "photo") state.data.photos = [];
      await saveState(env, key, state);
      await askField(env, chatId, state);
      return new Response("ok");
    }

    // form step
    const field = fields[state.idx];
    const advance = async () => {
      if (state.returnToSummary) {
        state.returnToSummary = false;
        await showSummary(env, chatId, state);
        await saveState(env, key, state);
        return;
      }
      state.idx += 1;
      if (state.idx >= fields.length) {
        await showSummary(env, chatId, state);
        await saveState(env, key, state);
      } else {
        await saveState(env, key, state);
        await askField(env, chatId, state);
      }
    };

    if (text === BTN_BACK) {
      if (state.returnToSummary) {
        state.returnToSummary = false;
        await showSummary(env, chatId, state);
        await saveState(env, key, state);
        return new Response("ok");
      }
      if (state.idx === 0) { await startMenu(); return new Response("ok"); }
      state.idx -= 1;
      await saveState(env, key, state);
      await askField(env, chatId, state);
      return new Response("ok");
    }

    if (text === BTN_SKIP && !field.required) {
      if (field.type !== "photo") state.data[field.key] = "";
      await advance();
      return new Response("ok");
    }

    if (field.type === "photo") {
      let item = null;
      if (msg.photo && msg.photo.length) item = { kind: "photo", file_id: msg.photo[msg.photo.length - 1].file_id };
      else if (msg.video) item = { kind: "video", file_id: msg.video.file_id };
      else if (msg.document) item = { kind: "document", file_id: msg.document.file_id };
      if (item) {
        state.data.photos = state.data.photos || [];
        state.data.photos.push(item);
        await saveState(env, key, state);
        await send(env, chatId, `ဓာတ်ပုံ ${state.data.photos.length} ပုံ ရပါပြီ။ နောက်ထပ် ပို့နိုင်ပါတယ်၊ ပြီးရင် "${BTN_PHOTO_DONE}" နှိပ်ပါ။`, fieldKeyboard(field));
        return new Response("ok");
      }
      if (text === BTN_PHOTO_DONE) { await advance(); return new Response("ok"); }
      await send(env, chatId, "ဓာတ်ပုံ ပို့ပေးပါ၊ ဒါမှမဟုတ် ကျော်ရန် / ပို့ပြီးပြီ button နှိပ်ပါ။", fieldKeyboard(field));
      return new Response("ok");
    }

    if (!text) { await askField(env, chatId, state); return new Response("ok"); }

    if (field.type === "choice" && !field.options.includes(text)) {
      // "အခြား" chosen previously is a valid option; free text also accepted for duration/style flexibility
      if (field.key === "duration" && state.data._duration_other) {
        state.data[field.key] = text;
        delete state.data._duration_other;
        await advance();
        return new Response("ok");
      }
      await send(env, chatId, "button ကို နှိပ်ပြီး ရွေးပေးပါ —", fieldKeyboard(field));
      return new Response("ok");
    }
    if (field.type === "choice" && field.key === "duration" && text === "အခြား") {
      state.data._duration_other = true;
      await saveState(env, key, state);
      await send(env, chatId, "လိုချင်တဲ့ Video ကြာချိန် ရိုက်ပို့ပေးပါ။ ဥပမာ — 90 sec",
        [[{ text: BTN_BACK }], [{ text: BTN_CANCEL }]]);
      return new Response("ok");
    }

    if (field.type === "age" || field.type === "number") {
      const num = toLatinDigits(text);
      const max = field.type === "age" ? 100 : 999;
      if (!/^\d{1,3}$/.test(num) || +num < 1 || +num > max) {
        await send(env, chatId, field.type === "age" ? "အသက်ကို ကိန်းဂဏန်းနဲ့ ပို့ပေးပါ။ ဥပမာ — 5" : "ကိန်းဂဏန်းနဲ့ ပို့ပေးပါ။", fieldKeyboard(field));
        return new Response("ok");
      }
      state.data[field.key] = num;
      await advance();
      return new Response("ok");
    }

    state.data[field.key] = text;
    await advance();
    return new Response("ok");
  },
};
