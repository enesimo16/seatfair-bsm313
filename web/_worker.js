// SeatFair · Cloudflare Pages sunucu kodu
// Yönetici girişi ortam değişkenleriyle doğrulanır: ADMIN_USER (düz metin) ve ADMIN_PASS (gizli).
// Bu değerler siteye ya da veritabanına yazılmaz; yalnızca Cloudflare panelinde tutulur.
const enc = new TextEncoder();
const dec = new TextDecoder();

const b64u = baytlar => btoa(String.fromCharCode(...new Uint8Array(baytlar))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const b64uCoz = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const json = (govde, kod = 200) => new Response(JSON.stringify(govde), {
  status: kod, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

async function esit(a, b) {                      // sabit zamanlı karşılaştırma
  const [x, y] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let fark = 0;
  for (let i = 0; i < u.length; i++) fark |= u[i] ^ v[i];
  return fark === 0;
}
async function anahtar(env) {
  const ham = await crypto.subtle.digest("SHA-256", enc.encode(`seatfair-token|${env.ADMIN_USER}|${env.ADMIN_PASS}`));
  return crypto.subtle.importKey("raw", ham, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}
async function imzala(env, yuk) {
  return b64u(await crypto.subtle.sign("HMAC", await anahtar(env), enc.encode(yuk)));
}

// Kart seri numarası veritabanına açık yazılmaz: yalnızca sunucunun bildiği anahtarla özeti saklanır.
async function kartOzeti(env, uid) {
  const ham = await crypto.subtle.digest("SHA-256", enc.encode(`seatfair-kart|${env.ADMIN_PASS}`));
  const k = await crypto.subtle.importKey("raw", ham, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", k, enc.encode(uid)));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!["/api/admin-login", "/api/admin-check", "/api/kart-ozet"].includes(url.pathname)) return env.ASSETS.fetch(request);

    if (request.method !== "POST") return json({ hata: "yontem" }, 405);
    if (!env.ADMIN_USER || !env.ADMIN_PASS) return json({ hata: "yapilandirilmamis" }, 503);
    let g;
    try { g = await request.json(); } catch (e) { return json({ hata: "gecersiz" }, 400); }

    if (url.pathname === "/api/kart-ozet") {
      const uid = String(g.uid || "").toLowerCase();
      if (!/^[0-9a-f]{8,20}$/.test(uid)) return json({ hata: "gecersiz" }, 400);
      await new Promise(r => setTimeout(r, 200));         // deneme yanılmayı yavaşlat
      return json({ ozet: await kartOzeti(env, uid) });
    }

    if (url.pathname === "/api/admin-login") {
      const k = await esit(String(g.kullanici || "").trim().toLowerCase(), String(env.ADMIN_USER).toLowerCase());
      const s = await esit(String(g.sifre || ""), String(env.ADMIN_PASS));
      if (!(k && s)) {
        await new Promise(r => setTimeout(r, 800));       // kaba kuvveti yavaşlat
        return json({ hata: "hatali" }, 401);
      }
      const bitis = Date.now() + 12 * 3600 * 1000;
      const yuk = b64u(enc.encode(JSON.stringify({ u: env.ADMIN_USER, exp: bitis })));
      return json({ token: `${yuk}.${await imzala(env, yuk)}`, kullanici: env.ADMIN_USER, bitis });
    }

    const [yuk, imza] = String(g.token || "").split(".");
    if (!yuk || !imza || !(await esit(imza, await imzala(env, yuk)))) return json({ hata: "gecersiz" }, 401);
    try {
      const p = JSON.parse(dec.decode(b64uCoz(yuk)));
      if (!(p.exp > Date.now())) return json({ hata: "sureDoldu" }, 401);
      return json({ tamam: true, kullanici: p.u });
    } catch (e) { return json({ hata: "gecersiz" }, 401); }
  }
};
