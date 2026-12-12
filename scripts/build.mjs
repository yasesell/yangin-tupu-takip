// src/app.html (Claude'daki uygulamanın kaynağı) → www/ (telefon uygulamasının içeriği)
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const www = path.join(root, "www"), lib = path.join(www, "lib");
fs.rmSync(www, { recursive: true, force: true }); fs.mkdirSync(lib, { recursive: true });
const nm = (p) => path.join(root, "node_modules", p);
const libs = {
  "supabase.js": nm("@supabase/supabase-js/dist/umd/supabase.js"),
  "591.supabase.js": nm("@supabase/supabase-js/dist/umd/591.supabase.js"),
  "jsbarcode.min.js": nm("jsbarcode/dist/JsBarcode.all.min.js"),
  "qrcode.js": nm("qrcode-generator/qrcode.js"),
  "zxing.min.js": nm("@zxing/library/umd/index.min.js"),
  "xlsx.full.min.js": nm("xlsx/dist/xlsx.full.min.js"),
};
for (const [n, src] of Object.entries(libs)) fs.copyFileSync(src, path.join(lib, n));
for (const f of ["config.js", "runtime.js"]) fs.copyFileSync(path.join(root, "src", f), path.join(www, f));

let s = fs.readFileSync(path.join(root, "src", "app.html"), "utf8");
const R = [];
const r = (a, b) => R.push([a, b]);
// libraries ship inside the app (works offline, no CDN)
r('<script src="https://cdnjs.cloudflare.com/ajax/libs/jsbarcode/3.11.6/JsBarcode.all.min.js"></script>', '<script src="lib/jsbarcode.min.js"></script>');
r('<script src="https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js"></script>', '<script src="lib/qrcode.js"></script>');
r('<script src="https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js"></script>', '<script src="lib/zxing.min.js"></script>\n<script src="lib/supabase.js"></script>\n<script src="config.js"></script>\n<script src="runtime.js"></script>');
r('s.src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";', 's.src="lib/xlsx.full.min.js";');
// photos come from signed storage links
r('const photoUrl = id => "/_blob/"+encodeURIComponent(id);', 'const photoUrl = id => (window.__blobUrls&&window.__blobUrls[id]) || "";');
// labels: the QR holds the plain code (read by the app's own scanner); old labels with a link still work
r('const fromScanner = raw => { let v=String(raw||"").trim(); const i=v.lastIndexOf("#"); if(i>=0 && /artifact/i.test(v.slice(0,i))) v=decodeURIComponent(v.slice(i+1));',
  'const fromScanner = raw => { let v=String(raw||"").trim(); const i=v.lastIndexOf("#"); if(i>=0 && /^https?:\\/\\//i.test(v)) v=decodeURIComponent(v.slice(i+1));');
r('const qrText = kod => /^[A-Za-z0-9-]+$/.test(kod) ? APP_LINK+"#"+kod : kod;', 'const qrText = kod => kod;');
// live camera scanning inside the app
r('$("camBtn").onclick = () => { audioCtx(); $("camFile").value=""; $("camFile").click(); };', fs.readFileSync(path.join(root, "src", "livecam.js"), "utf8"));
r('.chips{display:flex;gap:8px;flex-wrap:wrap}', `.chips{display:flex;gap:8px;flex-wrap:wrap}
.livecam{position:fixed;inset:0;z-index:1000;background:#000;display:flex;flex-direction:column}
.livecam video{flex:1;width:100%;height:100%;object-fit:cover;min-height:0}
.livecam .lframe{position:absolute;left:50%;top:45%;width:min(72vw,320px);aspect-ratio:1.4;transform:translate(-50%,-50%);border:3px solid #fff;border-radius:14px;box-shadow:0 0 0 100vmax rgba(0,0,0,.35)}
.livecam .lbar{position:absolute;left:0;right:0;bottom:0;display:flex;gap:12px;align-items:center;justify-content:space-between;padding:16px max(16px,env(safe-area-inset-left)) calc(16px + env(safe-area-inset-bottom));background:rgba(0,0,0,.6);color:#fff;font-size:15px}`);
// wording that referred to Claude
r('Kayıt için Claude hesabınızla giriş yapın.', 'Kayıt için giriş yapın.');
r('Ortak cihazda herkes kendi Claude hesabıyla girmelidir.', 'Ortak cihazda herkes kendi hesabıyla girmelidir.');
r(' Her ayın 1\'inde otomatik yedek de alınır.', ' Düzenli aralıklarla bu düğmeyle yedek alın.');
r('"Son otomatik yedek: "+trDate(d.tarih)+(d.ozet?" · "+d.ozet:"") : "Otomatik yedek henüz alınmadı."', '"Son otomatik yedek: "+trDate(d.tarih)+(d.ozet?" · "+d.ozet:"") : "Yedeği bu düğmeyle alın; dosya telefonunuza kaydedilir ya da paylaşılır."');
r('const APP_VERSION = "1.47";', 'const APP_VERSION = "1.48";');
r('const RELEASES = [\n', 'const RELEASES = [\n  ["1.48","11.12.2026",["Android ve iOS uygulaması: kayıtlar kurumun sunucusunda (Supabase) tutulur; e-posta ve şifreyle giriş","Yönetici, “Hesabım” düğmesinden kullanıcı ekler, rol ve şifre değiştirir, hesap kapatır","Uygulama içinde canlı kamerayla barkod ve QR okutma; Excel, form ve etiket dosyaları telefona kaydedilir ya da paylaşılır","QR etiketler artık yalnızca tüp kodunu taşır; eski bağlantılı QR etiketler de okunur"]],\n');
r('banner("Kayıtlar yalnızca Claude üzerinden açıldığında kaydedilir.");', 'banner("Uygulama başlatılamadı. Uygulamayı kapatıp yeniden açın.");');
for (const [a, b] of R) {
  const n = s.split(a).length - 1;
  if (n < 1) throw new Error("Eşleşmedi: " + a.slice(0, 80));
  s = s.split(a).join(b);
}
s = s.replaceAll("Kayıt için Claude hesabınızla giriş yapmış olmanız gerekir.", "Kayıt için giriş yapmış olmanız gerekir.");
// Capacitor native bridge gives safe-area insets; keep the page from zooming on input focus
s = s.replace('<meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover">', '<meta name=viewport content="width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover">');
if (/Claude/.test(s.replace(/RELEASES[\s\S]*?\];/, ""))) console.warn("Uyarı: metinde hâlâ 'Claude' geçiyor");
fs.writeFileSync(path.join(www, "index.html"), s);
console.log("www/index.html hazır (" + Math.round(s.length / 1024) + " KB)");
