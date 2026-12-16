"use strict";
const KOK = "https://lab1-ba775-default-rtdb.firebaseio.com";
const MASA = "/seatfair/masa1";
const FB_ANAHTAR = "AIzaSyDPJoRPn-5FbDpn48vwRGYzFyBlatiPTsY";   // Firebase web anahtarı (gizli değildir; yetkiyi veritabanı kuralları verir)
const OKUL_ALAN = "@sakarya.edu.tr";
const KATLAR = {
  "Zemin Kat": ["Salon A", "Salon B"],
  "1. Kat": ["Sessiz Çalışma Salonu", "Grup Çalışma Odası"],
  "2. Kat": ["Süreli Yayınlar", "Bilgisayar Salonu"]
};
const OLAY = {
  oturum_basladi:"Oturum açıldı", oturdu:"Masaya oturdu", mola:"Molaya çıktı", geri_dondu:"Geri döndü", ayrildi:"Masadan ayrıldı",
  habersiz_ayrildi:"Habersiz ayrıldı", gelmedi:"Oturmadı, oturum/rezervasyon iptal", sure_doldu:"Süre doldu", talep:"Masa istendi",
  uzatma:"Süre uzatıldı", rez:"Rezervasyon yapıldı", rez_ertelendi:"Rezervasyon ertelendi", rez_basladi:"Rezervasyon başladı",
  rez_iptal:"Rezervasyon iptal", rez_bitti:"Rezervasyon bitti", izinsiz_oturma:"Oturumsuz oturma"
};
const SAYFALAR = { genel:"Anasayfa", kutuphane:"Kütüphane", yogunluk:"Yoğunluk", kurallar:"Kurallar", rezervasyon:"Rezervasyonlarım", gecmis:"Geçmişim", kart:"Masaya Giriş",
                   tumrez:"Tüm Rezervasyonlar", kayitlar:"Kayıtlar ve İstatistik", yonetim:"Yönetim" };
const AYARLAR = { oturmaSure:5, molaSure:15, beklemeSure:3, rezTolerans:2, molaHakki:3, esik:1 };
const REZ = { gunSinir:7, enFazla:2, ertele:[15, 30, 60], ihlalSinir:3 };
const IHLAL = ["habersiz_ayrildi", "gelmedi"];
const PILOT = "0.0.1.1";                 // kat.salon.masa.sandalye: sensörlü tek sandalye
const PANO = new URLSearchParams(location.search).has("pano");   // giriş kapısı ekranı, oturumsuz
function yerAdi(yer) {
  const [k, s, m, c] = yer.split(".").map(Number), kat = Object.keys(KATLAR)[k];
  return `${kat} · ${KATLAR[kat][s]} · Masa ${m} · Sandalye ${c}`;
}
const gunBasi = gun => Math.floor(new Date(`${gun}T00:00`).getTime() / 1000);
const iki = n => String(n).padStart(2, "0");
const KAT_BILGI = {
  "Salon A":"Bireysel çalışma masaları", "Salon B":"Bireysel çalışma masaları",
  "Sessiz Çalışma Salonu":"Sessiz ve bireysel çalışma", "Grup Çalışma Odası":"Grup çalışması için masalar",
  "Süreli Yayınlar":"Dergi ve süreli yayın okuma alanı", "Bilgisayar Salonu":"Bilgisayarlı çalışma masaları"
};

const $ = id => document.getElementById(id);
const hepsi = s => [...document.querySelectorAll(s)];
const simdi = () => Math.floor(Date.now() / 1000);
const temizle = s => s.replace(/["\\{}<>]/g, "").trim();
const saat = sn => new Date(sn * 1000).toLocaleTimeString("tr-TR", { hour:"2-digit", minute:"2-digit" });
const gunSaat = sn => new Date(sn * 1000).toLocaleString("tr-TR", { day:"2-digit", month:"2-digit", hour:"2-digit", minute:"2-digit" });
const uzunTarih = sn => new Date(sn * 1000).toLocaleDateString("tr-TR", { day:"numeric", month:"long", weekday:"long" });
const yerelGun = sn => { const d = new Date(sn * 1000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
function kalan(sn) {
  if (sn < 60) return `${Math.max(0, sn)} sn`;
  const dk = Math.floor(sn / 60);
  if (dk < 60) return `${dk} dk`;
  const s = Math.floor(dk / 60), r = dk % 60;
  return s < 24 ? `${s} sa${r ? " " + r + " dk" : ""}` : `${Math.floor(s / 24)} gün`;
}
function el(etiket, sinif, metin) {
  const e = document.createElement(etiket);
  if (sinif) e.className = sinif;
  if (metin !== undefined) e.textContent = metin;
  return e;
}

let oturum = null;                       // { rol, no, ad, kim }
let masa = {}, ayar = {}, rezler = [], kayitlar = [];
let sonNabiz = null, nabizZamani = 0, sonKart = 0, formDoldu = false;
let girisModu = "giris";                 // giris | kayit
let ilkKurulum = false, kurulumOnay = false;
let acikYer = null, nfcAcik = false, nfcIs = null, rezHazir = false;
const yonetici = () => !!oturum && oturum.rol === "yonetici";

// ---------- veri ----------
async function istek(yol, yontem = "GET", veri) {
  // hesap ve kart kayıtları yalnızca e-postası doğrulanmış sahibince yazılabilir
  const jeton = yontem !== "GET" && /^\/seatfair\/(uyeler|kartlar)\//.test(yol) ? await kimlikJetonu() : "";
  const r = await fetch(`${KOK}${yol}.json${jeton ? "?auth=" + jeton : ""}`, { method: yontem, body: veri === undefined ? undefined : JSON.stringify(veri) });
  if (!r.ok) throw new Error("Veritabanı hatası");
  return r.json();
}
const kayit = (olay, kim) => istek("/seatfair_kayit", "POST", { olay, kim, zaman: { ".sv": "timestamp" } });
// ---------- bildirimler (toast) ve onay penceresi ----------
const TUR = {
  bilgi:{ simge:"i", baslik:"Bilgi" }, basari:{ simge:"✓", baslik:"Tamamlandı" },
  uyari:{ simge:"!", baslik:"Uyarı" }, hata:{ simge:"×", baslik:"Hata" }, ceza:{ simge:"!", baslik:"İhlal bildirimi" }
};
function turTahmin(t) {
  if (/yapılamadı|işlenemedi|açılamadı|okunamadı|bağlantı|hatalı|desteklen|yok\./i.test(t)) return "hata";
  if (/kalmadı|dolu|geçmiş|en fazla|zaten|seçin|girin|olmalı|yalnızca|artık|kapalı|yapamazsınız|değil|tanımlı değil|şu an/i.test(t)) return "uyari";
  if (/alındı|ertelendi|iptal edildi|kaydedildi|eklendi|boşaltıldı|tanımlandı|uzatıldı|başladı|temizlendi|iletildi|gönderildi|yayınlandı|silindi|ayrıldı|korumaya/i.test(t)) return "basari";
  return "bilgi";
}
function mesaj(t, tur) {
  tur = tur || turTahmin(t);
  const kutu = el("div", `bildirim ${tur}`);
  kutu.setAttribute("role", tur === "hata" || tur === "ceza" ? "alert" : "status");
  const icerik = el("div", "bildirim-icerik");
  icerik.append(el("b", "", TUR[tur].baslik), el("span", "", t));
  const kapat = el("button", "bildirim-kapat", "×");
  kapat.setAttribute("aria-label", "Kapat");
  const bitir = () => { kutu.classList.add("gidiyor"); setTimeout(() => kutu.remove(), 250); };
  kapat.onclick = bitir;
  kutu.append(el("div", "bildirim-simge", TUR[tur].simge), icerik, kapat);
  const yer = $("bildirimler");
  yer.append(kutu);
  while (yer.children.length > 4) yer.firstChild.remove();
  setTimeout(bitir, tur === "ceza" ? 12000 : 6500);
}
let diyalogCozum = null;
function diyalogGoster({ baslik, metin, tamam = "Tamam", vazgec = "Vazgeç", tur = "uyari", tek = false }) {
  $("diyalogBaslik").textContent = baslik;
  $("diyalogMetin").textContent = metin;
  $("diyalogTamam").textContent = tamam;
  $("diyalogVazgec").textContent = vazgec;
  $("diyalogVazgec").hidden = tek;
  $("diyalogSimge").textContent = TUR[tur].simge;
  $("diyalogSimge").className = `diyalog-simge ${tur}`;
  $("diyalogTamam").className = `dugme ${tur === "ceza" || tur === "hata" ? "kirmizi" : "mavi"}`;
  $("diyalog").hidden = false;
  $("diyalogTamam").focus();
  return new Promise(coz => { diyalogCozum = coz; });
}
function diyalogKapat(sonuc) {
  $("diyalog").hidden = true;
  const c = diyalogCozum;
  diyalogCozum = null;
  if (c) c(sonuc);
}
const onayla = (baslik, metin, tamam = "Evet", tur = "uyari") => diyalogGoster({ baslik, metin, tamam, tur });
const duyurGoster = (baslik, metin, tur) => diyalogGoster({ baslik, metin, tamam:"Anladım", tur, tek:true });
$("diyalogTamam").onclick = () => diyalogKapat(true);
$("diyalogVazgec").onclick = () => diyalogKapat(false);
$("diyalog").onclick = e => { if (e.target === $("diyalog")) diyalogKapat(false); };
document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("diyalog").hidden) diyalogKapat(false); });
function calistir(f) {
  return async e => {
    const dugme = e && e.currentTarget;
    if (dugme) dugme.disabled = true;
    try { await f(e); await oku(); }
    catch (x) { mesaj("İşlem yapılamadı. İnternet bağlantısını kontrol edin."); }
    finally { if (dugme) dugme.disabled = false; ciz(); }
  };
}
const durum = () => masa.durum || "bos";
const ayarDeger = ad => ayar[ad] ?? AYARLAR[ad];
const hak = () => (durum() === "bos" ? ayarDeger("molaHakki") : masa.molaHakki) ?? 3;
const benimMi = () => !!oturum && !yonetici() && masa.kullanici === oturum.kim;

// ---------- giriş ----------
async function ozetAl(metin) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(metin));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}
function oturumAc(o) {
  oturum = o;
  try { localStorage.setItem("seatfair_oturum", JSON.stringify(o)); } catch (e) {}
  $("gPin").value = "";
  location.hash = "";
  goster();
}
// Okul numarası harfle başlar (B251210406). Telefonda küçük harf ya da boşluk yazılsa da aynı sayılır.
const numaraDuzelt = v => v.toUpperCase().replace(/[^A-Z0-9]/g, "");
// Firebase Authentication (REST): e-posta + şifre, okul adresine doğrulama bağlantısı
async function kimlik(islem, govde) {
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:${islem}?key=${FB_ANAHTAR}`,
    { method:"POST", headers:{ "content-type":"application/json", "X-Firebase-Locale":"tr" }, body: JSON.stringify(govde) });
  const v = await r.json();
  if (!r.ok) throw Object.assign(new Error("kimlik"), { kod: String(v.error?.message || "").split(" ")[0] });
  return v;
}
let jetonOnbellek = { deger:"", bitis:0 };
async function kimlikJetonu() {
  if (!oturum?.yenile) return "";
  if (Date.now() < jetonOnbellek.bitis) return jetonOnbellek.deger;
  const r = await fetch(`https://securetoken.googleapis.com/v1/token?key=${FB_ANAHTAR}`,
    { method:"POST", headers:{ "content-type":"application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type:"refresh_token", refresh_token: oturum.yenile }) });
  if (!r.ok) return "";
  const v = await r.json();
  jetonOnbellek = { deger: v.id_token, bitis: Date.now() + 50 * 60 * 1000 };
  return v.id_token;
}
const KIMLIK_HATA = {
  EMAIL_EXISTS: "Bu numarayla hesap açılmış. Giriş yapın; hesabı siz açmadıysanız “Şifremi unuttum” ile geri alın.",
  INVALID_LOGIN_CREDENTIALS: "Numara ya da şifre hatalı. Hesabınız yoksa oluşturun.",
  TOO_MANY_ATTEMPTS_TRY_LATER: "Çok fazla deneme yapıldı. Biraz sonra yeniden deneyin.",
  WEAK_PASSWORD: "Şifre en az 6 karakter olmalıdır."
};
async function ogrenciGiris(no, sifre) {
  const email = no.toLowerCase() + OKUL_ALAN;
  if (sifre.length < 6) return mesaj("Şifre en az 6 karakter olmalıdır.");
  if (girisModu === "kayit") {
    const ad = temizle($("gAd").value);
    if (ad.length < 3) return mesaj("Ad Soyad girin.");
    const v = await kimlik("signUp", { email, password: sifre, returnSecureToken: true });
    await kimlik("update", { idToken: v.idToken, displayName: ad });
    await kimlik("sendOobCode", { requestType:"VERIFY_EMAIL", idToken: v.idToken });
    modAyarla("giris");
    $("gNo").value = no;
    return duyurGoster("E-postanızı doğrulayın", `${email} adresine bir bağlantı gönderdik. Bağlantıya tıklayıp buradan giriş yapın. Gelmediyse istenmeyen (spam) klasörüne bakın.`, "bilgi");
  }
  const v = await kimlik("signInWithPassword", { email, password: sifre, returnSecureToken: true });
  const u = (await kimlik("lookup", { idToken: v.idToken })).users[0];
  if (!u.emailVerified) {
    await kimlik("sendOobCode", { requestType:"VERIFY_EMAIL", idToken: v.idToken }).catch(() => {});
    return duyurGoster("E-posta doğrulanmadı", `${email} adresindeki doğrulama bağlantısına tıklayın, sonra yeniden giriş yapın.`, "uyari");
  }
  const ad = temizle(u.displayName || "") || no;
  jetonOnbellek = { deger: v.idToken, bitis: Date.now() + 50 * 60 * 1000 };
  oturum = { yenile: v.refreshToken };
  await istek(`/seatfair/uyeler/${no}`, "PUT", { ad });
  oturumAc({ rol:"ogrenci", giris:"eposta", no, ad, kim:`${ad} (${no.slice(-3)})`, yenile: v.refreshToken });
}
async function yoneticiGirisYap(k, s) {
  let r;
  try { r = await fetch("/api/admin-login", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify({ kullanici:k, sifre:s }) }); }
  catch (e) { return mesaj("Sunucuya ulaşılamadı. İnternet bağlantısını kontrol edin.", "hata"); }
  if (!r.ok) return mesaj("Numara ya da şifre hatalı.", "hata");
  const v = await r.json();
  // yönetici önce normal arayüzü görür; panel sağ üstteki düğmeyle açılır
  oturumAc({ rol:"ogrenci", giris:"yonetici", admin:true, no:"YONETICI", ad:`${v.kullanici}`, kim:`Yönetici (${v.kullanici})`, token:v.token, bitis:v.bitis });
}
async function girisiDene() {
  const ham = $("gNo").value.trim(), no = numaraDuzelt(ham), sifre = $("gPin").value;
  if (!ham || !sifre) return mesaj("Numara ve şifreyi girin.");
  if (/^[A-Z]\d{8,10}$/.test(no)) return ogrenciGiris(no, sifre);
  if (girisModu === "kayit") return mesaj("Okul numaranızı harfiyle girin (örnek: B251210406).");
  return yoneticiGirisYap(ham, sifre);
}
async function yoneticiDogrula() {
  if (!oturum || !oturum.admin) return true;
  if (!oturum.token || !(oturum.bitis > Date.now())) return false;
  try {
    const r = await fetch("/api/admin-check", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify({ token: oturum.token }) });
    return r.ok;
  } catch (e) { return true; }            // çevrimdışıyken oturumu düşürme
}
function modAyarla(yeni) {
  girisModu = yeni;
  const k = yeni === "kayit";
  $("adSatiri").hidden = !k;
  $("gPin").value = "";
  $("girisYap").textContent = k ? "Hesap Oluştur" : "Giriş";
  $("modDegistir").textContent = k ? "Hesabım var, giriş yap" : "Hesap oluştur";
}
$("modDegistir").onclick = () => modAyarla(girisModu === "kayit" ? "giris" : "kayit");
$("sifreUnuttum").onclick = async () => {
  const no = numaraDuzelt($("gNo").value);
  if (!/^[A-Z]\d{8,10}$/.test(no)) return mesaj("Önce okul numaranızı yazın.");
  try {
    await kimlik("sendOobCode", { requestType:"PASSWORD_RESET", email: no.toLowerCase() + OKUL_ALAN });
    mesaj("Şifre yenileme bağlantısı okul e-postanıza gönderildi.", "basari");
  } catch (e) { mesaj("Bağlantı gönderilemedi. Numarayı ve internet bağlantısını kontrol edin.", "hata"); }
};
$("yoneticiMod").onclick = () => {
  if (!oturum?.admin) return;
  oturum.rol = yonetici() ? "ogrenci" : "yonetici";
  try { localStorage.setItem("seatfair_oturum", JSON.stringify(oturum)); } catch (e) {}
  location.hash = yonetici() ? "#yonetim" : "#genel";
  goster();
};
$("sabisGiris").onclick = () => diyalogGoster({
  baslik:"SABİS ile giriş",
  metin:"SABİS'in dışarıdan uygulamalara açık bir giriş (OAuth) servisi yoktur; üniversite şifresi de bu uygulamaya yazılmamalıdır. Gerçek kullanımda giriş, Sakarya Üniversitesi Bilgi İşlem Daire Başkanlığı onayıyla SABİS üzerinden yapılır. Pilot aşamada öğrenci numaranız ve SeatFair şifrenizle giriş yapın.",
  tamam:"Anladım", tur:"bilgi", tek:true });
$("pinGoster").onchange = e => $("gPin").type = e.target.checked ? "text" : "password";
$("girisForm").onsubmit = e => {
  e.preventDefault();
  const dugme = $("girisYap");
  dugme.disabled = true;
  girisiDene()
    .catch(x => mesaj(KIMLIK_HATA[x.kod] || "Giriş yapılamadı. İnternet bağlantısını kontrol edin.", "hata"))
    .finally(() => dugme.disabled = false);
};
$("cikis").onclick = () => {
  oturum = null;
  jetonOnbellek = { deger:"", bitis:0 };
  try { localStorage.removeItem("seatfair_oturum"); } catch (e) {}
  location.hash = "";
  goster();
};

// ---------- masa işlemleri (öğrenci) ----------
const ISLEMLER = {
  async baslat() {
    await oku();
    if (durum() !== "bos") return mesaj("Masa şu an dolu.");
    const sure = ayarDeger("oturmaSure");
    await istek(MASA, "PATCH", { durum:"bekliyor", kullanici:oturum.kim, talep:false, kalkti:false, rezId:"", rezBit:0,
                                 bitis: simdi() + Math.round(sure * 60), molaHakki: ayarDeger("molaHakki") });
    await kayit("oturum_basladi", oturum.kim);
    mesaj(`Masa sizin için ayrıldı. ${sure} dakika içinde oturun.`);
  },
  async mola() {
    await oku();
    if (!benimMi() || !["dolu", "bekleme"].includes(durum())) return mesaj("Şu an molaya çıkamazsınız.");
    if (hak() <= 0) return mesaj("Mola hakkınız kalmadı.");
    const sure = ayarDeger("molaSure");
    await istek(MASA, "PATCH", { durum:"mola", bitis: simdi() + Math.round(sure * 60), kalkti: !masa.oturuyor, molaHakki: hak() - 1 });
    await kayit("mola", oturum.kim);
    mesaj(`Mola başladı. ${sure} dakika içinde dönün.`);
  },
  async uzat() {
    await oku();
    if (!benimMi() || durum() !== "bekliyor") return mesaj("Süre yalnızca oturmayı beklerken uzatılabilir.");
    if (masa.uzatildi === masa.bitis - 300) return mesaj("Süreyi yalnızca bir kez uzatabilirsiniz.");
    await istek(MASA, "PATCH", { bitis: masa.bitis + 300, uzatildi: masa.bitis });
    await kayit("uzatma", oturum.kim);
    mesaj("Süre 5 dakika uzatıldı.");
  },
  async ayril() {
    if (!await onayla("Masadan ayrıl", "Oturumunuz sona erecek ve masa başkalarına açılacak. Emin misiniz?", "Masadan Ayrıl")) return;
    await bosalt("ayrildi");
  },
  async iste() {
    await istek(MASA, "PATCH", { talep:true });
    await kayit("talep", oturum.kim);
    mesaj("İsteğiniz masadaki öğrenciye iletildi.");
  },
  async donecegim() {
    await istek(MASA, "PATCH", { talep:false });
    mesaj("Masayı korumaya devam ediyorsunuz.");
  }
};
async function bosalt(olay) {
  const kim = masa.kullanici || (oturum && oturum.kim) || "";
  if (masa.rezId) await istek(`/seatfair/rez/${masa.rezId}`, "DELETE");
  await istek(MASA, "PATCH", { durum:"bos", kullanici:"", talep:false, bitis:0, kalkti:false, rezId:"", rezBit:0 });
  await kayit(olay, kim);
  mesaj("Masa boşaltıldı.");
}
function masaPanelKur(yer) {
  yer.append($("masaSablon").content.cloneNode(true));
  yer.querySelectorAll("[data-is]").forEach(d => d.onclick = calistir(ISLEMLER[d.dataset.is]));
}

// ---------- rezervasyon ----------
const yerRezleri = yer => rezler.filter(r => r.yer === yer);
function rezSorun(yer, bas, bit, haric, yeni) {
  if (bas < simdi() - 59) return "Geçmiş bir saat seçtiniz.";
  if (bas > simdi() + REZ.gunSinir * 86400) return `En fazla ${REZ.gunSinir} gün sonrasına rezervasyon yapılabilir.`;
  if (yeni && ihlalSayisi() >= REZ.ihlalSinir) return `Son 7 günde ${REZ.ihlalSinir} ihlal işlendiği için yeni rezervasyon yapamazsınız. Kurallar sayfasına bakın.`;
  const hakki = puanHakki(adaletPuani(oturum.kim).puan);
  if (yeni && !hakki.rez) return "Adalet puanınız 50'nin altında olduğu için yeni rezervasyon yapamazsınız. Geçmişim sayfasına bakın.";
  if (yeni && bas > simdi() + hakki.gun * 86400) return `Adalet puanınızla en fazla ${hakki.gun} gün sonrasına rezervasyon yapabilirsiniz.`;
  if (yeni && rezler.filter(r => r.kim === oturum.kim && !r.aktif).length >= hakki.rez)
    return `Aynı anda en fazla ${hakki.rez} bekleyen rezervasyonunuz olabilir.`;
  const cakisan = r => r.id !== haric && bas < r.bit && bit > r.bas;
  if (yerRezleri(yer).some(cakisan)) return "Bu sandalyede o saat aralığı dolu.";
  if (rezler.some(r => r.kim === oturum.kim && cakisan(r))) return "O saatte zaten başka bir rezervasyonunuz var.";
  return "";
}
async function rezEt() {
  if (!acikYer || yonetici()) return;
  const yer = acikYer;
  const bas = gunBasi($("rTarih").value) + Number($("rSaat").value) * 3600 + Number($("rDakika").value) * 60;
  const bit = bas + Number($("rSure").value) * 60;
  await rezOku();
  const sorun = rezSorun(yer, bas, bit, null, true);
  if (sorun) return mesaj(sorun, "uyari");
  // pilot sandalyenin rezervasyonunu cihaz da okur; diğerleri ayrı yolda tutulur
  if (yer === PILOT) await istek("/seatfair/rez", "POST", { bas, bit, kim: oturum.kim, aktif: false });
  else await istek("/seatfair/rez_diger", "POST", { bas, bit, kim: oturum.kim, yer, aktif: false });
  await kayit("rez", oturum.kim);
  mesaj(`Rezervasyon alındı: ${uzunTarih(bas)} ${saat(bas)}`, "basari");
  await rezOku();
}
async function rezErtele(r, dk) {
  await rezOku();
  const guncel = rezler.find(x => x.id === r.id);
  if (!guncel || guncel.aktif) return mesaj("Bu rezervasyon artık ertelenemez.");
  const bas = guncel.bas + dk * 60, bit = guncel.bit + dk * 60;
  const sorun = rezSorun(r.yer, bas, bit, r.id, false);
  if (sorun) return mesaj(sorun);
  await istek(r.yol, "PATCH", { bas, bit });
  await kayit("rez_ertelendi", oturum.kim);
  mesaj(`Rezervasyon ${dk} dakika ertelendi: ${uzunTarih(bas)} ${saat(bas)}`);
  await rezOku();
}
async function rezIptal(r, yoneticiMi) {
  if (!await onayla("Rezervasyonu iptal et", "Bu rezervasyon silinecek. Devam edilsin mi?", "İptal Et")) return;
  await istek(r.yol, "DELETE");
  await kayit("rez_iptal", yoneticiMi ? `${r.kim} (yönetici iptal)` : oturum.kim);
  mesaj("Rezervasyon iptal edildi.");
  await rezOku();
}
$("rezEt").onclick = calistir(rezEt);
$("rTarih").onchange = () => yerCiz();

// ---------- sandalye penceresi ----------
function yerAc(yer) {
  acikYer = yer;
  const [, , m, c] = yer.split(".");
  $("yerBaslik").textContent = `Masa ${m} · Sandalye ${c}${yer === PILOT ? " (Pilot)" : ""}`;
  $("yerAlt").textContent = yerAdi(yer).split(" · ").slice(0, 2).join(" · ") + (yer === PILOT ? " · sensörlü" : " · sensör yok, yalnızca rezervasyon");
  $("yerCanli").hidden = yer !== PILOT;
  $("yerForm").hidden = yonetici();
  $("rTarih").value = $("sGun").value;
  // varsayılan başlangıç: seçilen saat, "Şu an" ise bir sonraki çeyrek
  const q = new Date((Math.floor(Date.now() / 900000) + 1) * 900000);
  const secilen = $("sSaat").value;
  if (secilen === "") {
    $("rSaat").value = q.getHours(); $("rDakika").value = q.getMinutes();
    if (yerelGun(q.getTime() / 1000) !== yerelGun(simdi()) && $("rTarih").selectedIndex === 0) $("rTarih").selectedIndex = 1;
  } else { $("rSaat").value = secilen; $("rDakika").value = 0; }
  $("yerDiyalog").hidden = false;
  yerCiz();
  ciz();
  $("yerKapat").focus();
}
function yerKapat() { acikYer = null; $("yerDiyalog").hidden = true; }
function yerCiz() {
  if (!acikYer || !oturum) return;
  const bas = gunBasi($("rTarih").value), son = bas + 86400;
  const liste = yerRezleri(acikYer).filter(r => r.bas < son && r.bit > bas);
  const yuzde = t => (Math.min(Math.max(t, bas), son) - bas) / 864;
  $("cizelge").replaceChildren(...liste.map(r => {
    const i = el("i", r.kim === oturum.kim ? "benim" : "");
    i.style.left = `${yuzde(r.bas)}%`; i.style.width = `${yuzde(r.bit) - yuzde(r.bas)}%`;
    return i;
  }));
  const dolu = $("doluAralik");
  dolu.replaceChildren();
  if (!liste.length) dolu.append(el("p", "bos-yazi", "Bu gün için rezervasyon yok, 24 saat boş."));
  for (const r of liste) {
    const benim = r.kim === oturum.kim;
    const et = el("span", `dolu-etiket${benim ? " benim" : ""}`, `${saat(r.bas)} – ${saat(r.bit)}${benim ? " (siz)" : (yonetici() ? " · " + r.kim : "")}`);
    if ((benim || yonetici()) && !r.aktif) {
      const sil = el("button", "etiket-sil", "İptal");
      sil.onclick = calistir(() => rezIptal(r, yonetici()));
      et.append(sil);
    }
    dolu.append(et);
  }
}
$("cizelge").onclick = e => {
  const k = $("cizelge").getBoundingClientRect();
  $("rSaat").value = Math.min(23, Math.max(0, Math.floor((e.clientX - k.left) / k.width * 24)));
  $("rDakika").value = 0;
};
$("yerKapat").onclick = yerKapat;
$("yerDiyalog").onclick = e => { if (e.target === $("yerDiyalog")) yerKapat(); };
document.addEventListener("keydown", e => { if (e.key === "Escape" && acikYer && $("diyalog").hidden) yerKapat(); });

// ---------- NFC kart ----------
// karta hiçbir şey yazılmaz; okunan seri numarası sunucuda özetlenir, açık hâli saklanmaz
async function kartOzeti(uid) {
  const r = await fetch("/api/kart-ozet", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify({ uid }) });
  if (!r.ok) throw new Error("ozet");
  return (await r.json()).ozet;
}
let nfcZaman = null;
async function kartOku(is) {
  if (!("NDEFReader" in window)) return mesaj("Bu cihazda web NFC yok. Android telefonda Chrome kullanın.");
  nfcIs = is;
  mesaj("Kartı telefonun arkasına yaklaştırın (30 saniye).");
  clearTimeout(nfcZaman);
  nfcZaman = setTimeout(() => { if (nfcIs === is) { nfcIs = null; mesaj("Süre doldu, kart okunamadı. Okuyucuyla tanımlamayı deneyin.", "uyari"); } }, 30000);
  if (nfcAcik) return;
  try {
    const okuyucu = new NDEFReader();
    await okuyucu.scan();
    nfcAcik = true;
    okuyucu.onreading = e => {
      if (Date.now() - sonKart < 3000) return;
      sonKart = Date.now();
      const uid = e.serialNumber.replace(/[^0-9a-zA-Z]/g, "").toLowerCase(), is = nfcIs;
      if (uid && is) kartOzeti(uid).then(is).catch(() => mesaj("Kart işlenemedi. İnternet bağlantısını kontrol edin.", "hata"));
    };
    okuyucu.onreadingerror = () => mesaj("Tarayıcı bu kartı okuyamadı. Kartınıza bir şey yazmayın; masadaki QR kodla giriş yapabilirsiniz.", "uyari");
  } catch (e) { mesaj("NFC açılamadı. Telefonda NFC'yi açın ve izin verin."); }
}
$("kartGiris").onclick = () => kartOku(async id => {
  if (oturum) return;
  const no = await istek(`/seatfair/kartlar/${id}`);
  const uye = no && await istek(`/seatfair/uyeler/${no}`);
  if (!uye) return mesaj("Bu kart tanımlı değil. Numaranızla girip Masaya Giriş sayfasından tanımlayın.");
  oturumAc({ rol:"ogrenci", giris:"kart", no:String(no), ad:uye.ad, kim:`${uye.ad} (${String(no).slice(-3)})` });
});
// öğrenciye tanımlı kart
let kartKimligi = null;
async function kartDurumCiz() {
  if (!oturum || yonetici()) return;
  const okur = "NDEFReader" in window;
  $("kartTanimla").disabled = !okur || !oturum.yenile;
  $("okuyucuTanimla").disabled = !oturum.yenile;
  $("kartOkut").disabled = !okur;
  $("kartUyari").hidden = okur;
  okuyucuDurumu().catch(() => {});
  const tumu = (await istek("/seatfair/kartlar")) || {};
  kartKimligi = Object.keys(tumu).find(id => String(tumu[id]) === oturum.no) || null;
  $("kartDurum").textContent = kartKimligi ? "Kart tanımlı" : "Tanımlı kart yok";
  $("kartDurum").className = `etiket ${kartKimligi ? "yesil" : "gri"}`;
  $("kartSil").hidden = !kartKimligi;
}
async function okuyucuDurumu() {
  const o = await istek("/seatfair/okuyucu");
  const bagli = !!o?.zaman && Date.now() - o.zaman < 90000;
  $("okuyucuDurum").textContent = bagli ? "Bağlı" : "Bağlı değil";
  $("okuyucuDurum").className = `etiket ${bagli ? "yesil" : "gri"}`;
}
// okuyucu tanımadığı kartın özetini buraya bırakır, kartı hesaba bu sayfa bağlar
$("okuyucuTanimla").onclick = calistir(async () => {
  const no = oturum.no, SURE = 90, sayac = $("okuyucuSayac"), dugme = $("okuyucuTanimla"), yazi = dugme.textContent;
  await istek("/seatfair/bekleyen", "PUT", { no, zaman:{ ".sv":"timestamp" } });
  sayac.hidden = false;
  try {
    const bas = Date.now();
    while (oturum?.no === no) {
      const kalan = SURE - Math.floor((Date.now() - bas) / 1000);
      if (kalan <= 0) break;
      sayac.textContent = `Kartınızı masadaki okuyucuya okutun. Kalan süre: ${kalan} sn`;
      dugme.textContent = `Bekleniyor… ${kalan} sn`;
      await new Promise(r => setTimeout(r, 1000));
      const b = await istek("/seatfair/bekleyen");
      if (b?.no !== no) { sayac.textContent = "Tanımlama başka bir istekle iptal edildi."; return mesaj("Tanımlama başka bir istekle iptal edildi.", "uyari"); }
      if (!b.ozet) continue;
      await istek("/seatfair/bekleyen", "DELETE");
      const sahip = await istek(`/seatfair/kartlar/${b.ozet}`);
      if (sahip && String(sahip) !== no) { sayac.textContent = "Bu kart başka bir hesaba tanımlı."; return mesaj("Bu kart başka bir hesaba tanımlı.", "hata"); }
      if (kartKimligi && kartKimligi !== b.ozet) await istek(`/seatfair/kartlar/${kartKimligi}`, "DELETE");
      await istek(`/seatfair/kartlar/${b.ozet}`, "PUT", no);
      sayac.textContent = "Kart tanımlandı.";
      mesaj("Kartınız hesabınıza tanımlandı.", "basari");
      return kartDurumCiz();
    }
    await istek("/seatfair/bekleyen", "DELETE");
    sayac.textContent = "Süre doldu, kart okunmadı. Tekrar deneyebilirsiniz.";
    mesaj("Süre doldu, kart okunmadı. Tekrar deneyin.", "uyari");
  } finally { dugme.textContent = yazi; }
});
$("kartTanimla").onclick = () => kartOku(async id => {
  const sahip = await istek(`/seatfair/kartlar/${id}`);
  nfcIs = null;
  if (sahip && String(sahip) !== oturum.no) return mesaj("Bu kart başka bir hesaba tanımlı.", "hata");
  if (kartKimligi && kartKimligi !== id) await istek(`/seatfair/kartlar/${kartKimligi}`, "DELETE");
  await istek(`/seatfair/kartlar/${id}`, "PUT", oturum.no);
  mesaj("Kartınız hesabınıza tanımlandı.", "basari");
  await kartDurumCiz();
});
$("kartSil").onclick = calistir(async () => {
  if (!kartKimligi || !await onayla("Kartı kaldır", "Bu kart artık hesabınızı açamayacak. Devam edilsin mi?", "Kaldır")) return;
  await istek(`/seatfair/kartlar/${kartKimligi}`, "DELETE");
  mesaj("Kart hesabınızdan kaldırıldı.");
  await kartDurumCiz();
});
$("etiketYaz").onclick = async () => {
  if (!("NDEFReader" in window)) return mesaj("Etiket yazmak için Android telefonda Chrome kullanın.", "uyari");
  if (!await onayla("Boş NFC etiketine yaz", "Yalnızca boş bir etiket kullanın. Öğrenci kartı, banka kartı ya da ulaşım kartı yaklaştırmayın.", "Etikete Yaz")) return;
  try {
    mesaj("Etiketi telefonun arkasına yaklaştırın.");
    // overwrite:false → üzerinde kayıt olan bir kartın ya da etiketin üstüne yazmaz
    await new NDEFReader().write({ records: [{ recordType: "url", data: $("qrLink").textContent }] }, { overwrite: false });
    mesaj("Etikete masa adresi yazıldı.", "basari");
  } catch (e) { mesaj("Etikete yazılamadı. NFC açık, etiket boş ve yazılabilir olmalı.", "hata"); }
};
// masadaki QR kodu ya da NFC etiketiyle gelen öğrenciye duruma uygun tek soru
async function masadanGeldi() {
  await oku();
  const d = durum();
  if (d === "bos") {
    if (await onayla("Masa 1 boş", "Bu masayı şimdi kullanmaya başlamak ister misiniz?", "Oturum Aç")) await ISLEMLER.baslat();
  } else if (!benimMi()) {
    if (!masa.talep && await onayla("Masa 1 dolu", "Masayı istediğinizi oturan öğrenciye bildirebilirsiniz.", "Masayı İstiyorum")) await ISLEMLER.iste();
    else if (masa.talep) mesaj("Bu masa dolu; isteğiniz zaten iletildi.");
  } else if (d === "dolu") {
    if (await onayla("Masa 1 sizde", "Masadan ayrılmak istiyor musunuz? Kısa bir ara için vazgeçip “Molaya Çık” düğmesini kullanın.", "Masadan Ayrıl")) await bosalt("ayrildi");
  } else mesaj("Masa sizde. Sandalyeye oturmanız yeterli.");
}
$("kartOkut").onclick = () => kartOku(async id => {
  const no = await istek(`/seatfair/kartlar/${id}`);
  if (String(no) !== oturum.no) return mesaj("Bu kart sizin hesabınıza tanımlı değil.");
  navigator.vibrate?.(150);
  await oku();
  if (durum() === "bos") await ISLEMLER.baslat();
  else if (!benimMi()) await ISLEMLER.iste();
  else if (durum() === "dolu") await bosalt("ayrildi");
  else mesaj("Masa sizde. Sandalyeye oturmanız yeterli.");
  await oku();
});

// ---------- yönetim ----------
$("kaydet").onclick = calistir(async () => {
  const yeni = {};
  for (const [ad, ilk] of Object.entries(AYARLAR)) yeni[ad] = $(ad).value === "" ? ilk : Number($(ad).value);
  await istek("/seatfair/ayar", "PATCH", yeni);
  formDoldu = false;
  mesaj("Ayarlar kaydedildi.");
});
$("buzzer").onclick = calistir(async () => { await istek(MASA, "PATCH", { buzzer:true }); mesaj("Buzzer komutu gönderildi."); });
$("sifirla").onclick = calistir(async () => {
  if (!await onayla("Masayı boşalt", "Masadaki öğrencinin oturumu sona erecek.", "Boşalt", "ceza")) return;
  await oku();
  await bosalt("ayrildi");
});
$("kayitSil").onclick = calistir(async () => {
  if (!await onayla("Kayıtları temizle", "Tüm kullanım kayıtları kalıcı olarak silinecek. Bu işlem geri alınamaz.", "Sil", "ceza")) return;
  await istek("/seatfair_kayit", "DELETE");
  await kayitOku();
  mesaj("Kayıtlar temizlendi.");
});
// ---------- duyurular ----------
const SEVIYE = { bilgi:"Bilgi", uyari:"Uyarı", ceza:"İhlal" };
let duyurular = [], duyuruHazir = false;
const gorulen = () => { try { return new Set(JSON.parse(localStorage.getItem("seatfair_gorulen") || "[]")); } catch (e) { return new Set(); } };
const gorulduYaz = s => { try { localStorage.setItem("seatfair_gorulen", JSON.stringify([...s].slice(-200))); } catch (e) {} };
async function duyuruOku() {
  const v = (await istek("/seatfair/duyurular")) || {};
  duyurular = Object.entries(v).map(([id, d]) => ({ id, ...d }))
    .filter(d => yonetici() || !d.hedef || d.hedef === oturum.kim)
    .sort((a, b) => (b.zaman || 0) - (a.zaman || 0)).slice(0, 30);
  duyuruCiz();
  if (yonetici()) return;
  const g = gorulen();
  const yeni = duyurular.filter(d => !g.has(d.id));
  if (!duyuruHazir) {                       // ilk yükleme: yalnızca kişiye özel uyarıları göster
    duyuruHazir = true;
    for (const d of yeni.filter(d => d.hedef && d.seviye !== "bilgi").reverse()) { g.add(d.id); await duyurGoster(d.baslik, d.metin, d.seviye === "ceza" ? "ceza" : "uyari"); }
    for (const d of yeni) g.add(d.id);
    gorulduYaz(g);
    return;
  }
  for (const d of yeni.reverse()) {
    g.add(d.id);
    if (d.hedef && d.seviye === "ceza") mesaj(`${d.baslik}: ${d.metin}`, "ceza");
    else mesaj(`${d.baslik}: ${d.metin}`, d.seviye === "uyari" ? "uyari" : "bilgi");
  }
  gorulduYaz(g);
}
function duyuruCiz() {
  const yer = $("duyuruListe");
  yer.replaceChildren();
  if (!duyurular.length) { const l = el("li"); l.append(el("div", "bos-yazi", "Yeni duyuru yok.")); yer.append(l); return; }
  for (const d of duyurular) {
    const li = el("li", `seviye-${d.seviye || "bilgi"}`);
    const kutu = el("div");
    const ust = el("b", "", `${SEVIYE[d.seviye] || "Bilgi"}${d.hedef ? " · size özel" : ""}`);
    kutu.append(ust, el("strong", "", d.baslik), document.createTextNode(d.metin));
    if (yonetici()) {
      if (d.hedef) kutu.append(el("small", "", ` (${d.hedef})`));
      const sil = el("button", "baglanti sil-duyuru", "Sil");
      sil.onclick = calistir(async () => { await istek(`/seatfair/duyurular/${d.id}`, "DELETE"); mesaj("Duyuru silindi."); await duyuruOku(); });
      kutu.append(sil);
    }
    li.append(el("time", "", d.zaman ? gunSaat(d.zaman / 1000) : ""), kutu);
    yer.append(li);
  }
}
$("dHedef").onchange = () => $("dNoSatiri").hidden = $("dHedef").value !== "ogrenci";
$("dGonder").onclick = calistir(async () => {
  const baslik = temizle($("dBaslik").value), metin = temizle($("dMetin").value);
  if (baslik.length < 3 || metin.length < 3) return mesaj("Başlık ve metin girin.");
  let hedef = "";
  if ($("dHedef").value === "ogrenci") {
    let no = numaraDuzelt($("dNo").value);
    let uye = no && await istek(`/seatfair/uyeler/${no}`);
    if (!uye && /^[A-Z]\d/.test(no)) { no = no.slice(1); uye = await istek(`/seatfair/uyeler/${no}`); }
    if (!uye) return mesaj("Bu numarayla kayıtlı öğrenci bulunamadı.");
    hedef = `${uye.ad} (${no.slice(-3)})`;
  }
  await istek("/seatfair/duyurular", "POST", { baslik, metin, hedef, seviye:$("dSeviye").value, zaman:{ ".sv":"timestamp" } });
  $("dBaslik").value = ""; $("dMetin").value = ""; $("dNo").value = "";
  mesaj(hedef ? "Duyuru öğrenciye gönderildi." : "Duyuru yayınlandı.");
  await duyuruOku();
});
let qrNesne = null;
function qrCiz() {
  const girdi = $("qrYer"), yer = /^\d+\.\d+\.\d+\.\d+$/.test(girdi.value.trim()) ? girdi.value.trim() : PILOT;
  const link = location.href.split(/[?#]/)[0] + "?yer=" + yer;
  $("qrLink").textContent = link;
  if (!window.QRCode) return;
  if (qrNesne) qrNesne.makeCode(link);
  else qrNesne = new QRCode($("qr"), { text: link, width: 160, height: 160 });
}
$("qrYer").oninput = qrCiz;

// ---------- okuma ----------
async function oku() {
  const [m, a] = await Promise.all([istek(MASA), istek("/seatfair/ayar")]);
  masa = m || {};
  ayar = a || {};
  ciz();
}
async function rezOku() {
  const [a, b] = await Promise.all([istek("/seatfair/rez"), istek("/seatfair/rez_diger")]);
  const cevir = (v, kok) => Object.entries(v || {}).map(([id, r]) => ({ ...r, id, yer: r.yer || PILOT, yol: `${kok}/${id}` }));
  rezler = [...cevir(a, "/seatfair/rez"), ...cevir(b, "/seatfair/rez_diger")].filter(r => r.bit > simdi()).sort((x, y) => x.bas - y.bas);
  rezHazir = true;
  rezCiz();
  ciz();
}
let kayitBaslangic = null;
function ihlalSayisi() {
  const sinir = Date.now() - 7 * 864e5;
  return kayitlar.filter(x => x.kim === oturum.kim && IHLAL.includes(x.olay) && x.zaman > sinir).length;
}
// ---------- adalet puanı: son 30 günün kayıtlarından hesaplanır, ayrıca saklanmaz ----------
const PUAN_CEZA = { habersiz_ayrildi:15, gelmedi:15, sure_doldu:10 };
function adaletPuani(kim) {
  const sinir = Date.now() - 30 * 864e5, odulGunleri = new Set(), hareketler = [];
  let puan = 100, onceki = "";
  for (const x of kayitlar.filter(x => x.kim === kim && x.zaman > sinir).sort((a, b) => a.zaman - b.zaman)) {
    let fark = 0;
    if (x.olay === "sure_doldu" && onceki === "habersiz_ayrildi") fark = 0;
    else if (PUAN_CEZA[x.olay]) fark = -PUAN_CEZA[x.olay];
    else if (x.olay === "ayrildi" && !odulGunleri.has(yerelGun(x.zaman / 1000))) { fark = 3; odulGunleri.add(yerelGun(x.zaman / 1000)); }
    const yeni = Math.min(100, Math.max(0, puan + fark));
    if (yeni !== puan) hareketler.push({ olay: x.olay, zaman: x.zaman, fark: yeni - puan });
    puan = yeni;
    onceki = x.olay;
  }
  return { puan, hareketler };
}
function puanHakki(puan) {
  if (puan >= 80) return { ad:"İyi", sinif:"yesil", rez:REZ.enFazla, gun:REZ.gunSinir };
  if (puan >= 50) return { ad:"Dikkat", sinif:"turuncu", rez:1, gun:3 };
  return { ad:"Kısıtlı", sinif:"kirmizi", rez:0, gun:0 };
}
async function kayitOku() {
  const r = await fetch(`${KOK}/seatfair_kayit.json?orderBy="$key"&limitToLast=300`);
  kayitlar = Object.values((await r.json()) || {});
  const son = Math.max(0, ...kayitlar.map(x => x.zaman || 0));
  if (kayitBaslangic === null) kayitBaslangic = son;               // açılıştan önceki olaylar için bildirim verme
  else if (son > kayitBaslangic) {
    for (const x of kayitlar.filter(x => x.zaman > kayitBaslangic)) {
      if (yonetici()) {
        if (x.olay === "izinsiz_oturma") mesaj("Boş masada izinsiz oturma algılandı.", "uyari");
        else if (IHLAL.includes(x.olay)) mesaj(`${x.kim || "Bir öğrenci"}: ${OLAY[x.olay]}.`, "uyari");
      } else if (x.kim === oturum.kim && ["sure_doldu", "rez_bitti"].includes(x.olay)) mesaj(`${OLAY[x.olay]}. Masa boşaltıldı.`, "uyari");
    }
    kayitBaslangic = son;
  }
  kayitCiz();
}

// ---------- çizim ----------
function hucreler(satir, degerler) {
  const tr = document.createElement("tr");
  for (const d of degerler) {
    const td = document.createElement("td");
    if (d instanceof Node) td.append(d); else td.textContent = d;
    tr.append(td);
  }
  satir.append(tr);
}
function rezCiz() {
  if (!oturum) return;
  const benim = rezler.filter(r => r.kim === oturum.kim);
  const yer = $("rezBenim");
  yer.replaceChildren();
  if (!benim.length) yer.append(el("p", "bos-yazi", "Henüz rezervasyonunuz yok. Kütüphane sayfasından bir sandalye seçin."));
  for (const r of benim) {
    const kart = el("div", "rez-kart");
    const bilgi = el("div", "rez-bilgi");
    bilgi.append(el("b", "", uzunTarih(r.bas)), el("span", "", `${saat(r.bas)} – ${saat(r.bit)}`), el("small", "", yerAdi(r.yer)));
    const rozet = el("span", `etiket ${r.aktif ? "yesil" : "mavi"}`, r.aktif ? "Aktif" : `Başlamasına ${kalan(Math.max(0, r.bas - simdi()))}`);
    bilgi.append(rozet);
    kart.append(bilgi);
    if (!r.aktif) {
      const islem = el("div", "rez-islem");
      const sec = el("select");
      sec.setAttribute("aria-label", "Erteleme süresi");
      for (const dk of REZ.ertele) sec.append(new Option(`${dk >= 60 ? dk / 60 + " saat" : dk + " dk"} ertele`, dk));
      const ert = el("button", "dugme turuncu", "Ertele");
      ert.onclick = calistir(() => rezErtele(r, Number(sec.value)));
      const ipt = el("button", "dugme gri", "İptal");
      ipt.onclick = calistir(() => rezIptal(r, false));
      islem.append(sec, ert, ipt);
      kart.append(islem);
    }
    yer.append(kart);
  }
  // yönetici: tüm rezervasyonlar
  const govde = $("tumRezTablo");
  govde.replaceChildren();
  for (const r of rezler) {
    let iptal = "";
    if (!r.aktif) {
      iptal = el("button", "dugme gri", "İptal");
      iptal.onclick = calistir(() => rezIptal(r, true));
    }
    hucreler(govde, [yerAdi(r.yer), gunSaat(r.bas), saat(r.bit), r.kim, r.aktif ? "Aktif" : "Bekliyor", iptal]);
  }
  if (!rezler.length) hucreler(govde, ["Kayıtlı rezervasyon yok.", "", "", "", "", ""]);
  planCiz();
  yerCiz();
  window.ekCiz?.();
}
function kayitCiz() {
  if (!oturum) return;
  const say = (liste, ...o) => liste.filter(x => o.includes(x.olay)).length;
  // öğrenci: yalnızca kendi geçmişi
  const benim = kayitlar.filter(x => x.kim === oturum.kim);
  $("gOturum").textContent = say(benim, "oturum_basladi", "rez_basladi");
  $("gMola").textContent = say(benim, "mola");
  $("gHabersiz").textContent = say(benim, "habersiz_ayrildi");
  $("gIptal").textContent = say(benim, "gelmedi", "rez_iptal");
  const g = $("gecmisTablo");
  g.replaceChildren();
  for (const x of benim.slice(-25).reverse()) hucreler(g, [x.zaman ? gunSaat(x.zaman / 1000) : "", OLAY[x.olay] || x.olay]);
  if (!benim.length) hucreler(g, ["Henüz hareketiniz yok.", ""]);

  // yönetici: tüm kayıtlar
  $("sOturum").textContent = say(kayitlar, "oturum_basladi", "rez_basladi");
  $("sMola").textContent = say(kayitlar, "mola");
  $("sHabersiz").textContent = say(kayitlar, "habersiz_ayrildi");
  $("sIptal").textContent = say(kayitlar, "gelmedi", "rez_iptal");
  $("sIzinsiz").textContent = say(kayitlar, "izinsiz_oturma");
  const saatler = Array.from({ length: 16 }, (_, i) => i + 8);
  const adet = saatler.map(s => kayitlar.filter(x => ["oturum_basladi", "rez_basladi"].includes(x.olay) && new Date(x.zaman).getHours() === s).length);
  const tepe = Math.max(1, ...adet);
  $("saatGrafik").replaceChildren(...saatler.map((s, i) => {
    const kol = document.createElement("div"), cubuk = document.createElement("i");
    cubuk.style.height = `${(adet[i] / tepe) * 100}px`;
    kol.append(adet[i] || "", cubuk, String(s).padStart(2, "0"));
    return kol;
  }));
  const govde = $("kayitTablo");
  govde.replaceChildren();
  for (const x of kayitlar.slice(-25).reverse()) hucreler(govde, [x.zaman ? gunSaat(x.zaman / 1000) : "", OLAY[x.olay] || x.olay, x.kim || "-"]);
  if (!kayitlar.length) hucreler(govde, ["Henüz kayıt yok.", "", ""]);
  window.ekCiz?.();
}
const secilenKat = () => Number($("sKat").value), secilenSalon = () => Number($("sSalon").value);
function salonDoldur() {
  const salonlar = Object.values(KATLAR)[secilenKat()];
  $("sSalon").replaceChildren(...salonlar.map((s, i) => new Option(s, i)));
}
function gunleriDoldur() {
  const secenekler = () => Array.from({ length: REZ.gunSinir + 1 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() + i);
    const sn = d.getTime() / 1000;
    return new Option(`${i === 0 ? "Bugün · " : i === 1 ? "Yarın · " : ""}${uzunTarih(sn)}`, yerelGun(sn));
  });
  for (const id of ["sGun", "rTarih"]) {
    const eski = $(id).value;
    $(id).replaceChildren(...secenekler());
    if ([...$(id).options].some(o => o.value === eski)) $(id).value = eski;
  }
}
function secimKur() {
  $("sKat").replaceChildren(...Object.keys(KATLAR).map((k, i) => new Option(k, i)));
  salonDoldur();
  gunleriDoldur();
  $("sSaat").replaceChildren(new Option("Şu an", ""), ...Array.from({ length: 24 }, (_, i) => new Option(`${iki(i)}:00`, i)));
  $("rSaat").replaceChildren(...Array.from({ length: 24 }, (_, i) => new Option(iki(i), i)));
  $("rDakika").replaceChildren(...[0, 15, 30, 45].map(d => new Option(iki(d), d)));
  $("sKat").onchange = () => { salonDoldur(); planCiz(); };
  for (const id of ["sSalon", "sSaat"]) $(id).onchange = planCiz;
  $("sGun").onchange = () => { if ($("sGun").selectedIndex > 0 && $("sSaat").value === "") $("sSaat").value = 9; planCiz(); };
}
let planImzasi = "";
function planCiz() {
  if (!oturum) return;
  const k = secilenKat(), s = secilenSalon(), salonAdi = Object.values(KATLAR)[k][s];
  const gun = $("sGun").value, sa = $("sSaat").value;
  const canli = sa === "" && $("sGun").selectedIndex === 0;
  const an = sa === "" ? (canli ? simdi() : gunBasi(gun) + 43200) : gunBasi(gun) + Number(sa) * 3600;
  const d = durum(), canliSinif = d === "bos" ? "bos" : (d === "mola" || d === "bekleme" ? "mola" : "dolu");
  $("kPilot").textContent = { bos:"Boş", mola:"Molada", dolu:"Dolu" }[canliSinif];
  const pilotSalon = k === 0 && s === 0;
  const durumlar = Array.from({ length: 32 }, (_, i) => {
    const m = Math.floor(i / 4) + 1, c = i % 4 + 1, yer = `${k}.${s}.${m}.${c}`;
    const r = yerRezleri(yer).find(x => x.bas <= an && x.bit > an);
    if (yer === PILOT && canli && canliSinif !== "bos") return { yer, m, c, sinif:canliSinif };
    return { yer, m, c, sinif: r ? (r.kim === oturum.kim ? "benim" : "rezerve") : "serbest" };
  });
  $("salonOzet").textContent = `${salonAdi} · ${KAT_BILGI[salonAdi] || ""} · ${canli ? "şu anki durum" : `${uzunTarih(an)} ${saat(an)}`} · ${durumlar.filter(x => x.sinif === "serbest").length} / 32 sandalye boş${pilotSalon ? " · pilot salon" : ""}`;
  const imza = JSON.stringify(durumlar);
  if (imza === planImzasi) return;            // değişmediyse yeniden çizme (odak ve hover korunsun)
  planImzasi = imza;
  const ad = { serbest:"boş", rezerve:"rezerve", benim:"sizin rezervasyonunuz", bos:"boş", dolu:"dolu", mola:"molada" };
  $("plan").replaceChildren(...Array.from({ length: 8 }, (_, m) => {
    const kutu = el("div", "masa-kutu"), koltuklar = el("div", "koltuklar");
    for (const x of durumlar.slice(m * 4, m * 4 + 4)) {
      const b = el("button", `koltuk ${x.sinif}${x.yer === PILOT ? " pilot" : ""}`, x.c);
      b.type = "button";
      b.title = `Masa ${x.m} · Sandalye ${x.c}: ${ad[x.sinif]}`;
      b.setAttribute("aria-label", b.title);
      b.onclick = () => yerAc(x.yer);
      koltuklar.append(b);
    }
    kutu.append(el("div", "masa-ust", `Masa ${m + 1}`), koltuklar);
    return kutu;
  }));
}
function ipucu() {
  const d = durum();
  if (yonetici()) return "Yönetici hesabı masayı yalnızca izler; müdahale için Yönetim sayfasını kullanın.";
  if (d === "bos") return "Masa boş. Oturum açtığınızda sizin için ayrılır.";
  if (!benimMi()) return masa.talep ? "Masa sahibine isteğiniz iletildi." : "Masa başka bir öğrenci tarafından kullanılıyor. İsterseniz “Masayı İstiyorum” ile haber verebilirsiniz.";
  return { bekliyor:"Süre dolmadan sandalyeye oturun. Gerekirse bir kez 5 dakika uzatabilirsiniz.",
           dolu:"Kısa bir ara için “Molaya Çık”, işiniz bittiyse “Masadan Ayrıl”.",
           mola:"Mola süresi dolmadan sandalyeye geri oturun.",
           bekleme:"Sandalyeden haber vermeden kalktınız. Geri oturun ya da molaya çıkın." }[d] || "";
}
let sonPlanDurumu = "";
function ciz() {
  if (!oturum) return;
  const d = durum(), y = yonetici();
  const yazilar = { bos:"Boş", bekliyor:"Oturması bekleniyor", dolu:"Dolu", mola:"Molada", bekleme:"Ayrıldı, bekleniyor" };
  const sinif = { bos:"yesil", bekliyor:"kirmizi", dolu:"kirmizi", mola:"turuncu", bekleme:"turuncu" };
  const hedef = ["bekliyor", "mola", "bekleme"].includes(d) ? masa.bitis : (d === "dolu" ? masa.rezBit : 0);
  let sayac = "";
  if (hedef) {
    const k = Math.max(0, hedef - simdi());
    const baslik = { bekliyor:"Oturmak için", mola:"Mola bitimine", bekleme:"Dönmek için", dolu:"Rezervasyon bitimine" }[d];
    sayac = `${baslik} ${Math.floor(k / 60)} dk ${String(k % 60).padStart(2, "0")} sn`;
  }
  const benimRez = rezler.filter(r => r.kim === oturum.kim && !r.aktif)[0];
  const sonraki = yerRezleri(PILOT).find(r => !r.aktif && (y || r.kim === oturum.kim));
  const benim = benimMi();
  const uzatildi = masa.uzatildi === masa.bitis - 300;

  for (const yer of [$("masaDetayYeri"), $("secimYeri")]) {
    const bul = ad => yer.querySelector(`[data-d="${ad}"]`);
    bul("rozet").textContent = yazilar[d] || d;
    bul("rozet").className = `etiket buyuk ${sinif[d] || "gri"}`;
    bul("sayac").textContent = sayac;
    bul("kullanici").textContent = d === "bos" ? "-" : (benim || y ? masa.kullanici || "-" : "Başka bir öğrenci");
    bul("sandalye").textContent = masa.oturuyor ? "Oturuyor" : "Kimse yok";
    bul("hak").textContent = hak();
    bul("siradakiEtiket").textContent = y ? "Sıradaki rezervasyon" : "Sıradaki rezervasyonum";
    bul("siradaki").textContent = sonraki ? `${uzunTarih(sonraki.bas)} ${saat(sonraki.bas)}${y ? " · " + sonraki.kim : ""}` : "Yok";
    bul("talep").hidden = !(benim && masa.talep && d !== "bos");
    bul("ipucu").textContent = ipucu();
    const dugme = ad => yer.querySelector(`.ana [data-is="${ad}"]`);
    dugme("baslat").disabled = d !== "bos";
    dugme("mola").disabled = !benim || !["dolu", "bekleme"].includes(d) || hak() <= 0;
    dugme("uzat").disabled = !benim || d !== "bekliyor" || uzatildi;
    dugme("ayril").disabled = !benim || d === "bos";
    dugme("iste").disabled = d === "bos" || benim || !!masa.talep;
  }
  if (sonPlanDurumu !== d) { sonPlanDurumu = d; planCiz(); }
  hepsi("[data-ayar]").forEach(e => e.textContent = ayarDeger(e.dataset.ayar));
  $("pDurum").textContent = y ? $("cihaz").textContent
    : (benim && d !== "bos" ? `Masa 1 sizde: ${yazilar[d]}` : (benimRez ? `Sıradaki rezervasyon: ${saat(benimRez.bas)}` : "Aktif masanız yok"));

  if (masa.nabiz !== undefined && masa.nabiz !== sonNabiz) {
    if (sonNabiz !== null) nabizZamani = Date.now();
    sonNabiz = masa.nabiz;
  }
  const canli = Date.now() - nabizZamani < 15000;
  $("cihaz").textContent = canli ? "Cihaz çevrimiçi" : "Cihaz bekleniyor";
  $("cihaz").className = `etiket ${canli ? "yesil" : "gri"}`;
  if (y) {
    $("cihazYazi").textContent = canli ? "çevrimiçi" : "bekleniyor";
    $("basinc").textContent = masa.basinc ?? "-";
    $("oturuyor").textContent = masa.oturuyor ? "dolu" : "boş";
    if (!formDoldu && masa.durum) {
      for (const ad of Object.keys(AYARLAR)) $(ad).value = ayarDeger(ad);
      formDoldu = true;
    }
  }
}
// cihaz kapalıysa süre dolumunu uygulama yapar
let yedekCalisiyor = false;
async function yedekKontrol() {
  if (yedekCalisiyor || Date.now() - nabizZamani < 20000) return;
  if (!["bekliyor", "mola", "bekleme"].includes(durum()) || !masa.bitis || simdi() < masa.bitis + 5) return;
  yedekCalisiyor = true;
  try { await bosalt("sure_doldu"); await oku(); } finally { yedekCalisiyor = false; }
}

// ---------- sayfa geçişi ----------
function izinli(ad) {
  const a = document.querySelector(`.yan a[href="#${ad}"]`);
  return !!a && (!a.dataset.rol || a.dataset.rol === (oturum && oturum.rol));
}
function sayfaCiz() {
  let ad = location.hash.slice(1);
  if (!SAYFALAR[ad] || !izinli(ad)) ad = "genel";
  hepsi("[data-sayfa]").forEach(s => s.hidden = s.dataset.sayfa !== ad);
  hepsi(".yan a").forEach(a => a.classList.toggle("secili", a.hash === `#${ad}`));
  $("sayfaBaslik").textContent = SAYFALAR[ad];
  document.title = `${SAYFALAR[ad]} · SeatFair`;
  menuKapat();
  yerKapat();
  if (ad === "yonetim") qrCiz();
  if (ad === "kart") kartDurumCiz().catch(() => {});
  window.ekCiz?.();
  window.scrollTo(0, 0);
}
function menuKapat() {
  $("yan").classList.remove("acik");
  $("ortu").classList.remove("acik");
  $("menuAc").setAttribute("aria-expanded", "false");
}
function goster() {
  if (PANO) { $("girisEkrani").hidden = true; $("uygulama").hidden = true; return; }
  $("girisEkrani").hidden = !!oturum;
  $("uygulama").hidden = !oturum;
  document.body.classList.toggle("yonetici", yonetici());
  if (!oturum) { yerKapat(); modAyarla("giris"); return; }
  planImzasi = "";
  gunleriDoldur();
  const y = yonetici();
  hepsi(".yan a").forEach(a => a.hidden = !!a.dataset.rol && a.dataset.rol !== oturum.rol);
  $("kimlik").textContent = oturum.ad;
  $("yoneticiMod").hidden = !oturum.admin;
  $("yoneticiMod").textContent = y ? "Kullanıcı görünümü" : "Yönetici";
  $("pAd").textContent = oturum.ad;
  $("pNo").textContent = oturum.admin ? "Yönetici hesabı" : oturum.no;
  $("pBirim").innerHTML = y ? "MERKEZ KÜTÜPHANE<br>YÖNETİM" : "MERKEZ KÜTÜPHANE<br>PİLOT UYGULAMA";
  $("ustEtiket").textContent = y ? "Yönetim Paneli" : "Oturma Yönetim Sistemi";
  const qrParam = new URLSearchParams(location.search);
  const qrYer = /^\d+\.\d+\.\d+\.\d+$/.test(qrParam.get("yer") || "") ? qrParam.get("yer") : null;
  const qrIle = (qrParam.get("masa") || qrYer) && !location.hash;
  if (qrIle) history.replaceState(null, "", location.pathname + "#genel");
  formDoldu = false;
  sayfaCiz();
  planCiz();
  ciz();
  if (qrIle && !y) {
    // sensörlü pilot sandalye: doğrudan oturum sorusu; diğer sandalyeler: o sandalyenin rezervasyon penceresi
    if (qrYer && qrYer !== PILOT) yerAc(qrYer); else calistir(masadanGeldi)();
  }
  oku().catch(() => {});
  duyuruHazir = false; kayitBaslangic = null;
  duyuruOku().catch(() => {});
  rezOku().catch(() => {});
  kayitOku().catch(() => {});
}
window.addEventListener("hashchange", () => { if (oturum) sayfaCiz(); });
$("menuAc").onclick = () => {
  const acik = $("yan").classList.toggle("acik");
  $("ortu").classList.toggle("acik", acik);
  $("menuAc").setAttribute("aria-expanded", String(acik));
};
$("ortu").onclick = menuKapat;
document.addEventListener("keydown", e => { if (e.key === "Escape") menuKapat(); });

masaPanelKur($("masaDetayYeri"));
masaPanelKur($("secimYeri"));
secimKur();
try { if (!PANO) oturum = JSON.parse(localStorage.getItem("seatfair_oturum")); } catch (e) {}
// eski (PIN'li) oturumlar yeniden giriş yapar
if (oturum && !oturum.giris) { oturum = null; try { localStorage.removeItem("seatfair_oturum"); } catch (e) {} }
goster();
yoneticiDogrula().then(ok => { if (!ok) { oturum = null; try { localStorage.removeItem("seatfair_oturum"); } catch (e) {} goster(); mesaj("Yönetici oturumunun süresi doldu. Yeniden giriş yapın.", "uyari"); } });
setInterval(() => { if (oturum?.admin) yoneticiDogrula().then(ok => { if (!ok) $("cikis").click(); }); }, 300000);
setInterval(() => { if (oturum) duyuruOku().catch(() => {}); }, 6000);

setInterval(() => { if (oturum) oku().then(yedekKontrol).catch(() => { $("cihaz").textContent = "Bağlantı yok"; }); }, 1500);
setInterval(() => { if (oturum) rezOku().catch(() => {}); }, 5000);
setInterval(() => { if (oturum) kayitOku().catch(() => {}); }, 8000);
