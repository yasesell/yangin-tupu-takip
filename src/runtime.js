/* Yangın Tüpü Takip – mobil çalışma katmanı.
   Claude'daki uygulamanın kullandığı window.claude arayüzünü Supabase ile karşılar:
   db (belge yolu ile kayıt), user (giriş yapan kişi), downloads (dosya kaydetme / paylaşma), assets (fotoğraf ve kat planı). */
(function () {
  "use strict";
  const CFG = window.YTT_CONFIG;
  const sb = window.supabase.createClient(CFG.url, CFG.anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "ytt-oturum" },
    realtime: { params: { eventsPerSecond: 20 } },
  });
  window.__sb = sb;
  const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const T = "belgeler", PAGE = 1000;
  const clone = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));
  const parentOf = (p) => p.split("/").slice(0, -1).join("/");
  const idOf = (p) => p.split("/").pop();
  const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function dbError(e, fallback) {
    const msg = (e && (e.message || e.error_description)) || fallback || "Kayıt yapılamadı";
    const code = e && (e.code === "42501" || /row-level security|permission/i.test(msg)) ? "permission_denied" : (e && e.code) || "error";
    const err = new Error(code === "permission_denied" ? "Bu işlem için yetkiniz yok." : msg);
    err.code = code;
    return err;
  }

  /* ---------------- realtime: one channel, fan out to subscribers ---------------- */
  const subs = new Set();
  let channel = null;
  function ensureChannel() {
    if (channel) return;
    channel = sb
      .channel("belgeler-degisiklik")
      .on("postgres_changes", { event: "*", schema: "public", table: T }, (pl) => {
        const row = pl.new && pl.new.yol ? pl.new : null, old = pl.old && pl.old.yol ? pl.old : null;
        const path = (row || old || {}).yol;
        if (!path) return;
        subs.forEach((s) => { try { s.onChange(path, pl.eventType === "DELETE" ? null : row); } catch (e) { console.error(e); } });
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED" && channel._wasDown) { channel._wasDown = false; subs.forEach((s) => s.refresh && s.refresh()); }
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") channel._wasDown = true;
      });
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) subs.forEach((s) => s.refresh && s.refresh()); });

  /* ---------------- query helpers ---------------- */
  const field = (k) => (k === "__name__" ? "yol" : "veri->>" + k);
  function applyServer(q, f, ord, lim) {
    f.forEach(([k, op, v]) => {
      const col = field(k), sv = v == null ? null : typeof v === "object" ? JSON.stringify(v) : String(v);
      if (op === "==") q = sv == null ? q.is(col, null) : q.eq(col, sv);
      else if (op === "!=") q = q.neq(col, sv);
      else if (op === ">=") q = q.gte(col, sv);
      else if (op === "<=") q = q.lte(col, sv);
      else if (op === ">") q = q.gt(col, sv);
      else if (op === "<") q = q.lt(col, sv);
      else if (op === "in") q = q.in(col, (v || []).map(String));
    });
    if (ord) q = q.order(field(ord[0]), { ascending: ord[1] !== "desc", nullsFirst: false });
    else q = q.order("yol", { ascending: true });
    return q;
  }
  const val = (d, k) => (k === "__name__" ? undefined : d && d[k]);
  function matches(d, f) {
    return f.every(([k, op, v]) => {
      const y = val(d, k), a = y == null ? null : String(y), b = v == null ? null : String(v);
      if (op === "==") return a === b;
      if (op === "!=") return a !== b;
      if (a == null) return false;
      if (op === ">=") return a >= b;
      if (op === "<=") return a <= b;
      if (op === ">") return a > b;
      if (op === "<") return a < b;
      if (op === "in") return (v || []).map(String).includes(a);
      return true;
    });
  }
  async function fetchRows(col, f, ord, lim) {
    const out = [];
    for (let from = 0; ; from += PAGE) {
      const want = lim ? Math.min(PAGE, lim - out.length) : PAGE;
      if (want <= 0) break;
      let q = sb.from(T).select("yol, veri").eq("koleksiyon", col);
      q = applyServer(q, f, ord, lim).range(from, from + want - 1);
      const { data, error } = await q;
      if (error) throw dbError(error, "Kayıtlar okunamadı");
      out.push(...data);
      if (data.length < want) break;
    }
    return out;
  }
  const docSnap = (path, data) => ({ id: idOf(path), ref: { path }, exists: data != null, data: () => clone(data == null ? undefined : data), metadata: { fromCache: false, hasPendingWrites: false } });
  function snapOf(rows) {
    const docs = rows.map((r) => docSnap(r.yol, r.veri));
    return { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false, hasPendingWrites: false }, forEach: (fn) => docs.forEach(fn) };
  }
  function sortRows(rows, ord) {
    if (!ord) return rows.sort((a, b) => (a.yol < b.yol ? -1 : a.yol > b.yol ? 1 : 0));
    const dir = ord[1] === "desc" ? -1 : 1;
    return rows.sort((a, b) => {
      const x = val(a.veri, ord[0]), y = val(b.veri, ord[0]);
      if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
      return (String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0) * dir;
    });
  }

  function query(col, f = [], ord = null, lim = null, after = null) {
    const api = {
      path: col,
      where: (a, b, c) => query(col, [...f, [a, b, c]], ord, lim, after),
      orderBy: (a, b) => query(col, f, [a, b || "asc"], lim, after),
      limit: (n) => query(col, f, ord, n, after),
      startAfter: (v) => query(col, ord ? [...f, [ord[0], ord[1] === "desc" ? "<" : ">", v && v.data ? val(v.data(), ord[0]) : v]] : f, ord, lim),
      doc: (id) => doc(col + "/" + (id || rid())),
      add: async (d) => { const r = doc(col + "/" + rid()); await r.set(d); return r; },
      get: async () => snapOf(await fetchRows(col, f, ord, lim)),
      onSnapshot(next, err) {
        ensureChannel();
        let rows = new Map(), alive = true, timer = null, loading = null;
        const emit = () => { if (!alive) return; let list = sortRows([...rows.values()], ord); if (lim) list = list.slice(0, lim); next(snapOf(list)); };
        const refresh = () => {
          if (loading) return loading;
          loading = fetchRows(col, f, ord, lim)
            .then((list) => { rows = new Map(list.map((r) => [r.yol, r])); emit(); })
            .catch((e) => { if (alive && err) err(e); })
            .finally(() => { loading = null; });
          return loading;
        };
        const s = {
          refresh,
          onChange(path, row) {
            if (parentOf(path) !== col) return;
            if (lim) { clearTimeout(timer); timer = setTimeout(refresh, 250); return; } // a limited window: ask the server again
            if (row && matches(row.veri, f)) rows.set(path, { yol: path, veri: row.veri }); else rows.delete(path);
            clearTimeout(timer); timer = setTimeout(emit, 30);
          },
        };
        subs.add(s); refresh();
        return () => { alive = false; clearTimeout(timer); subs.delete(s); };
      },
    };
    return api;
  }

  function doc(path) {
    return {
      id: idOf(path), path,
      collection: (c) => query(path + "/" + c),
      async get() {
        const { data, error } = await sb.from(T).select("veri").eq("yol", path).maybeSingle();
        if (error) throw dbError(error, "Kayıt okunamadı");
        return docSnap(path, data ? data.veri : null);
      },
      async set(d) {
        const { error } = await sb.from(T).upsert({ yol: path, koleksiyon: parentOf(path), veri: clone(d) }, { onConflict: "yol" });
        if (error) throw dbError(error);
      },
      async update(d) {
        const { data, error } = await sb.rpc("belge_guncelle", { p_yol: path, p_degisiklik: clone(d) });
        if (error) throw dbError(error);
        if (!data) { const e = new Error("Kayıt bulunamadı"); e.code = "not_found"; throw e; }
      },
      async delete() {
        const { error } = await sb.from(T).delete().eq("yol", path);
        if (error) throw dbError(error, "Kayıt silinemedi");
      },
      async acquire() { return { acquired: true }; },
      async release() { return {}; },
      onSnapshot(next, err) {
        ensureChannel();
        let alive = true;
        const refresh = () => this.get().then((s) => alive && next(s)).catch((e) => alive && err && err(e));
        const s = { refresh: () => refresh(), onChange: (p, row) => { if (p === path && alive) next(docSnap(path, row ? row.veri : null)); } };
        subs.add(s); refresh();
        return () => { alive = false; subs.delete(s); };
      },
    };
  }
  const db = {
    doc, collection: (c) => query(c),
    batch() { const ops = []; return { set: (r, d) => ops.push(() => r.set(d)), update: (r, d) => ops.push(() => r.update(d)), delete: (r) => ops.push(() => r.delete()), commit: async () => { for (const o of ops) await o(); } }; },
  };

  /* ---------------- signed-in person ---------------- */
  let ME = null; // row of uyeler
  const names = new Map();
  async function loadMembers() {
    const { data } = await sb.from("uyeler").select("uid, ad, email, yonetici, aktif");
    (data || []).forEach((u) => names.set(u.uid, u));
    return data || [];
  }
  const user = {
    id: async () => ME.uid,
    me: async () => ({ id: ME.uid, name: ME.ad || ME.email }),
    isOwner: async () => !!ME.yonetici,
    canEdit: async () => !!ME.yonetici,
    can: async (what) => (what === "data.write" ? !!ME.aktif : !!ME.yonetici),
    profiles: async (ids) => {
      if (ids.some((i) => !names.has(i))) await loadMembers();
      return Object.fromEntries(ids.map((i) => [i, { id: i, name: (names.get(i) || {}).ad || "" }]));
    },
    search: async (q) => { await loadMembers(); q = String(q || "").toLocaleLowerCase("tr"); return [...names.values()].filter((u) => !q || (u.ad || "").toLocaleLowerCase("tr").includes(q)).map((u) => ({ id: u.uid, name: u.ad })); },
  };

  /* ---------------- files: save or share ---------------- */
  const blobToBase64 = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1]); r.onerror = no; r.readAsDataURL(blob); });
  const downloads = {
    async save({ filename, data }) {
      const type = /\.html?$/i.test(filename) ? "text/html" : /\.xlsx$/i.test(filename) ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : /\.png$/i.test(filename) ? "image/png" : /\.csv$/i.test(filename) ? "text/csv" : "application/octet-stream";
      const blob = data instanceof Blob ? data : new Blob([data], { type });
      if (NATIVE) {
        const P = window.Capacitor.Plugins;
        const base64 = await blobToBase64(blob);
        const w = await P.Filesystem.writeFile({ path: filename, data: base64, directory: "CACHE", recursive: true });
        try { await P.Share.share({ title: filename, files: [w.uri], dialogTitle: "Dosyayı kaydet veya paylaş" }); }
        catch (e) { if (!/cancel/i.test(String(e && e.message))) throw e; }
        return { status: "saved" };
      }
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
      return { status: "saved" };
    },
  };

  /* ---------------- photos and floor plans ---------------- */
  const BUCKET = "dosyalar", URL_TTL = 7 * 24 * 3600;
  window.__blobUrls = {};
  async function signAll(ids) {
    for (let i = 0; i < ids.length; i += 100) {
      const part = ids.slice(i, i + 100);
      const { data } = await sb.storage.from(BUCKET).createSignedUrls(part, URL_TTL);
      (data || []).forEach((x) => { if (x.signedUrl) window.__blobUrls[x.path] = x.signedUrl; });
    }
    signedAt = Date.now();
  }
  async function listAll() {
    const out = [];
    for (let off = 0; ; off += 1000) {
      const { data, error } = await sb.storage.from(BUCKET).list("", { limit: 1000, offset: off, sortBy: { column: "created_at", order: "asc" } });
      if (error) throw dbError(error, "Dosyalar listelenemedi");
      out.push(...(data || []).filter((x) => x.id));
      if (!data || data.length < 1000) break;
    }
    return out;
  }
  let signedAt = 0;
  document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - signedAt > 5 * 24 * 3600 * 1000) listAll().then((f) => signAll(f.map((x) => x.name))).catch(() => {}); });
  const assets = {
    async upload(blob) {
      const ext = (blob.type.split("/")[1] || "bin").replace("jpeg", "jpg").replace(/[^a-z0-9]/g, "");
      const id = rid() + "." + ext;
      const { error } = await sb.storage.from(BUCKET).upload(id, blob, { contentType: blob.type || "application/octet-stream", upsert: false });
      if (error) throw dbError(error, "Dosya yüklenemedi");
      await signAll([id]);
      return { id, url: window.__blobUrls[id], sizeBytes: blob.size, contentType: blob.type };
    },
    async delete(id) { const { error } = await sb.storage.from(BUCKET).remove([id]); if (error) throw dbError(error, "Dosya silinemedi"); delete window.__blobUrls[id]; return { deleted: true }; },
    async list() {
      const all = await listAll(); let bytes = 0;
      const items = all.map((x) => { const sz = (x.metadata && x.metadata.size) || 0; bytes += sz; return { id: x.name, url: window.__blobUrls[x.name], sizeBytes: sz, contentType: (x.metadata && x.metadata.mimetype) || "", createdAt: x.created_at }; });
      return { assets: items, usage: { files: items.length, bytes } };
    },
  };

  /* ---------------- sign-in screen ---------------- */
  function gateHTML(first) {
    return `<div class="ytt-gate"><form class="ytt-card" novalidate>
      <div class="ytt-mark" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 7h6v13a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1z"/><path d="M12 7V4h-2M12 4h3l2 2"/><path d="M9 12h6"/></svg></div>
      <h1>Yangın Tüpü Takip</h1>
      <p class="ytt-sub">${first ? "İlk kurulum: yönetici hesabını oluşturun. Diğer kullanıcıları daha sonra siz eklersiniz." : "Kurumunuzun verdiği e-posta ve şifreyle giriş yapın."}</p>
      ${first ? `<label>Adınız soyadınız<input name="ad" autocomplete="name" required></label>` : ""}
      <label>E-posta<input name="email" type="email" autocomplete="username" inputmode="email" required></label>
      <label>Şifre<input name="sifre" type="password" autocomplete="${first ? "new-password" : "current-password"}" minlength="8" required></label>
      <p class="ytt-err" role="alert" hidden></p>
      <button type="submit">${first ? "Yönetici hesabını oluştur" : "Giriş yap"}</button>
      ${first ? "" : `<p class="ytt-sub" style="margin-top:14px">Hesabınız yoksa uygulama yöneticisinden isteyin.</p>`}
    </form></div>`;
  }
  const GATE_CSS = `.ytt-gate{position:fixed;inset:0;z-index:2000;display:grid;place-items:center;padding:24px max(16px,env(safe-area-inset-left)) ;background:#16202b;overflow:auto}
  .ytt-card{width:min(100%,380px);background:#fff;color:#16202b;border-radius:16px;padding:28px 24px;display:grid;gap:12px;font:15px/1.45 "IBM Plex Sans",system-ui,sans-serif;box-shadow:0 20px 60px rgba(0,0,0,.35)}
  .ytt-card h1{margin:0;font-size:22px} .ytt-sub{margin:0;color:#5a6673;font-size:13.5px}
  .ytt-mark{width:46px;height:46px;border-radius:12px;background:#c8102e;display:grid;place-items:center} .ytt-mark svg{width:26px;height:26px}
  .ytt-card label{display:grid;gap:5px;font-size:13px;font-weight:600;color:#3c4752}
  .ytt-card input{min-height:46px;border:1px solid #cdd5de;border-radius:10px;padding:0 12px;font:inherit;font-size:16px;color:#16202b;background:#fff}
  .ytt-card input:focus{outline:none;border-color:#c8102e;box-shadow:0 0 0 3px rgba(200,16,46,.15)}
  .ytt-card button{min-height:48px;border:0;border-radius:10px;background:#c8102e;color:#fff;font:inherit;font-weight:700;font-size:16px;cursor:pointer;margin-top:4px}
  .ytt-card button:disabled{opacity:.6} .ytt-err{margin:0;color:#b3261e;font-size:13.5px;font-weight:600}
  .ytt-dlg{border:0;border-radius:14px;padding:0;width:min(560px,calc(100vw - 24px));max-height:calc(100vh - 40px)}
  .ytt-dlg::backdrop{background:rgba(10,15,20,.5)}
  .ytt-dlg .h{display:flex;align-items:center;justify-content:space-between;padding:14px 18px;border-bottom:1px solid #e3e8ee;font-weight:700}
  .ytt-dlg .b{padding:16px 18px;display:grid;gap:12px;font-size:14px}
  .ytt-dlg table{width:100%;border-collapse:collapse;font-size:13.5px} .ytt-dlg td,.ytt-dlg th{padding:7px 6px;border-bottom:1px solid #eef1f4;text-align:left;vertical-align:middle}
  .ytt-dlg input,.ytt-dlg select{min-height:38px;border:1px solid #cdd5de;border-radius:8px;padding:0 10px;font:inherit;width:100%}
  .ytt-dlg .row{display:grid;grid-template-columns:1fr 1fr;gap:8px} .ytt-dlg .btns{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}
  .ytt-dlg button{min-height:38px;border:1px solid #cdd5de;border-radius:8px;background:#fff;font:inherit;font-weight:600;padding:0 14px;cursor:pointer}
  .ytt-dlg button.p{background:#c8102e;border-color:#c8102e;color:#fff} .ytt-dlg .note{color:#5a6673;font-size:12.5px;margin:0}
  .ver.acct{display:inline-grid;place-items:center;padding:0 6px} .ver.acct svg{width:14px;height:14px}
  @media (prefers-color-scheme: dark){ .ytt-dlg{background:#1b2531;color:#e8edf2} .ytt-dlg .h{border-color:#2c3846} .ytt-dlg td,.ytt-dlg th{border-color:#2c3846} .ytt-dlg input,.ytt-dlg select,.ytt-dlg button{background:#121a23;color:#e8edf2;border-color:#3a4756} .ytt-dlg button.p{background:#c8102e;border-color:#c8102e} }`;

  async function edge(islem, payload) {
    const { data, error } = await sb.functions.invoke("kullanicilar", { body: { islem, ...payload } });
    if (error) {
      let msg = error.message;
      try { const j = await error.context.json(); if (j && j.hata) msg = j.hata; } catch (_) {}
      throw new Error(msg);
    }
    if (data && data.hata) throw new Error(data.hata);
    return data;
  }

  const TR_ERR = (m) => /Invalid login credentials/i.test(m) ? "E-posta ya da şifre hatalı." : /banned/i.test(m) ? "Hesabınız kapatılmış. Yöneticinize başvurun." : /fetch|network/i.test(m) ? "Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin." : m;

  async function signedInMember() {
    const { data } = await sb.auth.getSession();
    if (!data || !data.session) return null;
    const { data: row } = await sb.from("uyeler").select("*").eq("uid", data.session.user.id).maybeSingle();
    if (!row || !row.aktif) { await sb.auth.signOut(); return null; }
    return row;
  }

  let ready = null;
  function login() {
    if (ready) return ready;
    ready = (async () => {
      const st = document.createElement("style"); st.textContent = GATE_CSS; document.head.appendChild(st);
      let row = null;
      try { row = await signedInMember(); } catch (_) {}
      if (row) { ME = row; return; }
      let first = false;
      try { const { data } = await sb.rpc("kurulum_bekliyor"); first = data === true; } catch (_) {}
      const wrap = document.createElement("div"); wrap.innerHTML = gateHTML(first); document.body.appendChild(wrap);
      const form = wrap.querySelector("form"), errEl = wrap.querySelector(".ytt-err"), btn = wrap.querySelector("button");
      await new Promise((resolve) => {
        form.onsubmit = async (e) => {
          e.preventDefault(); errEl.hidden = true; btn.disabled = true;
          const fd = new FormData(form), email = String(fd.get("email") || "").trim(), sifre = String(fd.get("sifre") || "");
          try {
            if (first) {
              const ad = String(fd.get("ad") || "").trim();
              if (!ad) throw new Error("Adınızı yazın.");
              if (sifre.length < 8) throw new Error("Şifre en az 8 karakter olmalı.");
              await edge("ilk", { email, sifre, ad });
            }
            const { error } = await sb.auth.signInWithPassword({ email, password: sifre });
            if (error) throw error;
            const r = await signedInMember();
            if (!r) throw new Error("Bu hesap uygulamaya tanımlı değil ya da kapatılmış. Yöneticinize başvurun.");
            ME = r; wrap.remove(); resolve();
          } catch (ex) { errEl.textContent = TR_ERR(ex.message || String(ex)); errEl.hidden = false; btn.disabled = false; }
        };
      });
    })();
    return ready;
  }

  /* ---------------- account and user management ---------------- */
  function accountDialog() {
    let d = document.getElementById("yttAcct");
    if (!d) { d = document.createElement("dialog"); d.id = "yttAcct"; d.className = "ytt-dlg"; document.body.appendChild(d); }
    const paint = async () => {
      const list = ME.yonetici ? (await loadMembers()).sort((a, b) => (a.ad || "").localeCompare(b.ad || "", "tr")) : [];
      d.innerHTML = `<div class="h"><span>Hesabım</span><button type="button" data-x>Kapat</button></div>
        <div class="b"><div><b>${esc(ME.ad)}</b><br><span class="note">${esc(ME.email)} · ${ME.yonetici ? "Yönetici" : "Personel"}</span></div>
        <div class="btns" style="justify-content:flex-start"><button type="button" data-out>Çıkış yap</button></div>
        ${ME.yonetici ? `<hr style="border:0;border-top:1px solid #e3e8ee;margin:4px 0">
          <b>Kullanıcılar (${list.length})</b>
          <div style="overflow-x:auto"><table><thead><tr><th>Ad</th><th>E-posta</th><th>Rol</th><th>Durum</th><th></th></tr></thead><tbody>
          ${list.map((u) => `<tr><td>${esc(u.ad)}</td><td>${esc(u.email)}</td><td><select data-rol="${u.uid}" ${u.uid === ME.uid ? "disabled" : ""}><option value="0" ${u.yonetici ? "" : "selected"}>Personel</option><option value="1" ${u.yonetici ? "selected" : ""}>Yönetici</option></select></td>
            <td><select data-akt="${u.uid}" ${u.uid === ME.uid ? "disabled" : ""}><option value="1" ${u.aktif ? "selected" : ""}>Açık</option><option value="0" ${u.aktif ? "" : "selected"}>Kapalı</option></select></td>
            <td><button type="button" data-pw="${u.uid}">Şifre</button></td></tr>`).join("")}
          </tbody></table></div>
          <b>Yeni kullanıcı</b>
          <div class="row"><input data-n="ad" placeholder="Ad soyad"><input data-n="email" type="email" placeholder="E-posta"></div>
          <div class="row"><input data-n="sifre" placeholder="İlk şifre (en az 8 karakter)"><select data-n="yonetici"><option value="0">Personel</option><option value="1">Yönetici</option></select></div>
          <p class="note">Personel kontrol, arıza, DÖF ve eğitim kaydı yapar. Yönetici ayrıca tüp, konum, kat planı ve ayarları düzenler, kullanıcı ekler. İlk şifreyi kişiye siz iletin.</p>
          <p class="ytt-err" data-err hidden></p>
          <div class="btns"><button type="button" class="p" data-add>Kullanıcıyı ekle</button></div>` : ""}</div>`;
    };
    d.onclick = async (e) => {
      const t = e.target; const err = d.querySelector("[data-err]");
      const fail = (ex) => { if (err) { err.textContent = ex.message || String(ex); err.hidden = false; } else alert(ex.message); };
      if (t.closest("[data-x]")) return d.close();
      if (t.closest("[data-out]")) { await sb.auth.signOut(); location.reload(); return; }
      if (t.closest("[data-add]")) {
        const g = (n) => d.querySelector(`[data-n="${n}"]`).value.trim();
        t.disabled = true;
        try { await edge("ekle", { ad: g("ad"), email: g("email"), sifre: g("sifre"), yonetici: g("yonetici") === "1" }); await paint(); }
        catch (ex) { fail(ex); t.disabled = false; }
        return;
      }
      const pw = t.closest("[data-pw]");
      if (pw) {
        const row = pw.closest("tr"); if (row.nextElementSibling && row.nextElementSibling.dataset.pwrow) { row.nextElementSibling.remove(); return; }
        const tr = document.createElement("tr"); tr.dataset.pwrow = "1";
        tr.innerHTML = `<td colspan="5"><div class="row"><input placeholder="Yeni şifre (en az 8 karakter)" data-newpw><button type="button" class="p" data-setpw="${pw.dataset.pw}">Şifreyi değiştir</button></div></td>`;
        row.after(tr); return;
      }
      const sp = t.closest("[data-setpw]");
      if (sp) { sp.disabled = true; try { await edge("sifre", { uid: sp.dataset.setpw, sifre: sp.parentElement.querySelector("[data-newpw]").value }); sp.textContent = "Değiştirildi"; } catch (ex) { fail(ex); sp.disabled = false; } }
    };
    d.onchange = async (e) => {
      const t = e.target, err = d.querySelector("[data-err]");
      try {
        if (t.dataset.rol) await edge("guncelle", { uid: t.dataset.rol, yonetici: t.value === "1" });
        if (t.dataset.akt) await edge("guncelle", { uid: t.dataset.akt, aktif: t.value === "1" });
      } catch (ex) { if (err) { err.textContent = ex.message; err.hidden = false; } await paint(); }
    };
    paint().then(() => d.showModal());
  }
  function addAccountButton() {
    const h1 = document.querySelector(".brand h1"); if (!h1 || document.getElementById("acctBtn")) return;
    const b = document.createElement("button"); b.type = "button"; b.id = "acctBtn"; b.className = "ver acct"; b.title = "Hesabım" + (ME.yonetici ? " ve kullanıcılar" : "");
    b.setAttribute("aria-label", b.title);
    b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>`;
    b.onclick = accountDialog; h1.appendChild(b);
  }

  /* ---------------- the window.claude facade ---------------- */
  const caps = { db, user, downloads, assets };
  let boot = null;
  window.claude = {
    use: async (name) => {
      boot = boot || (async () => {
        await login();
        try { const files = await listAll(); await signAll(files.map((x) => x.name)); } catch (_) {}
        addAccountButton();
      })();
      await boot;
      return caps[name] ?? null;
    },
  };
  window.__ytt = { sb, signOut: () => sb.auth.signOut().then(() => location.reload()) };
})();
