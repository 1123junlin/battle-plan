/** 作戰計劃：後端
 *  資料存在你自己的 Google 試算表。第一次請執行 setup()。 */
var SETUP_KEY = '__KEY__';   // 只用於第一次設定密碼的專屬連結
var MAX = 49000;             // 試算表單格上限 50,000 字

function props_() { return PropertiesService.getScriptProperties(); }

function setup() {
  var p = props_();
  if (!p.getProperty('SHEET')) {
    var ss = SpreadsheetApp.create('作戰計劃_資料');
    var a = ss.getSheets()[0]; a.setName('資料');
    a.getRange(1, 1, a.getMaxRows(), 3).setNumberFormat('@');
    a.getRange(1, 1, 1, 3).setValues([['編號', '內容', '更新時間']]); a.setFrozenRows(1);
    p.setProperty('SHEET', ss.getId());
  }
  if (!p.getProperty('SECRET')) p.setProperty('SECRET', Utilities.getUuid() + Utilities.getUuid());
  return 'OK';
}

function doGet() { return out_({ ok: true }); }

function doPost(e) {
  return out_(safe_(function () {
    var d = JSON.parse(e.postData.contents);
    if (d.action === 'setpw') return setPw_(d);
    if (d.action === 'login') return login_(d);
    if (!auth_(d.token)) throw new Error('LOGIN');
    if (d.action === 'load') return { docs: load_() };
    if (d.action === 'put') {
      var lock = LockService.getScriptLock(); lock.waitLock(20000);
      try { put_(d.items); SpreadsheetApp.flush(); } finally { lock.releaseLock(); }
      return {};
    }
    throw new Error('未知的動作');
  }));
}

function safe_(f) { try { var r = f(); r.ok = true; return r; } catch (x) { return { ok: false, error: String(x.message || x) }; } }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* ---------- 密碼 ---------- */
function hex_(b) { return b.map(function (x) { return ('0' + (x & 255).toString(16)).slice(-2); }).join(''); }
function sign_(t) { return hex_(Utilities.computeHmacSha256Signature(t, props_().getProperty('SECRET'), Utilities.Charset.UTF_8)); }
function token_() {
  var exp = String(Date.now() + 180 * 864e5);
  return exp + '.' + sign_(exp + '|' + props_().getProperty('PW'));
}
function auth_(t) {
  if (!t || !props_().getProperty('PW')) return false;
  var a = String(t).split('.');
  return a.length === 2 && Number(a[0]) > Date.now() && a[1] === sign_(a[0] + '|' + props_().getProperty('PW'));
}
function setPw_(d) {
  if (SETUP_KEY.length < 20 || d.key !== SETUP_KEY) throw new Error('設定連結不正確');
  if (props_().getProperty('PW')) throw new Error('密碼已經設定過了，請拿掉網址 # 後面的字再登入');
  if (!d.password || String(d.password).length < 8) throw new Error('密碼至少 8 個字');
  props_().setProperty('PW', sign_('pw|' + d.password));
  return { token: token_() };
}
function login_(d) {
  var c = CacheService.getScriptCache(), n = Number(c.get('fail') || 0);
  if (n >= 10) throw new Error('嘗試太多次，請 10 分鐘後再試');
  if (!props_().getProperty('PW')) throw new Error('尚未設定密碼，請先開啟設定連結');
  if (sign_('pw|' + d.password) !== props_().getProperty('PW')) {
    c.put('fail', String(n + 1), 600); throw new Error('密碼不正確');
  }
  c.remove('fail');
  return { token: token_() };
}
/** 忘記密碼時：在編輯器執行這個函式，再重新開啟設定連結 */
function resetPassword() { props_().deleteProperty('PW'); }

/* ---------- 資料 ---------- */
function sheet_() { return SpreadsheetApp.openById(props_().getProperty('SHEET')).getSheetByName('資料'); }
function load_() {
  var o = {}, sh = sheet_(), n = sh.getLastRow();
  if (n > 1) sh.getRange(2, 1, n - 1, 2).getValues().forEach(function (r) { if (r[0]) o[r[0]] = String(r[1]); });
  return o;
}
function put_(items) {
  var ks = Object.keys(items || {});
  ks.forEach(function (k) {
    if (!/^(roster|act|days)\/[\w-]{1,60}$/.test(k)) throw new Error('資料編號錯誤');
    var v = items[k];
    if (v !== null && (typeof v !== 'string' || v.length > MAX || v.charAt(0) !== '{')) throw new Error('這筆資料太長，請縮短備註');
  });
  var sh = sheet_(), n = sh.getLastRow(), at = {}, now = new Date().toISOString();
  if (n > 1) sh.getRange(2, 1, n - 1, 1).getValues().forEach(function (r, i) { if (r[0]) at[r[0]] = i + 2; });
  var add = [], del = [];
  ks.forEach(function (k) {
    if (items[k] === null) { if (at[k]) del.push(at[k]); }
    else if (at[k]) sh.getRange(at[k], 2, 1, 2).setValues([[items[k], now]]);
    else add.push([k, items[k], now]);
  });
  if (add.length) {
    var need = n + add.length - sh.getMaxRows();
    if (need > 0) sh.insertRowsAfter(sh.getMaxRows(), need + 200);
    sh.getRange(n + 1, 1, add.length, 3).setNumberFormat('@').setValues(add);
  }
  del.sort(function (a, b) { return b - a; }).forEach(function (r) { sh.deleteRow(r); });
}
