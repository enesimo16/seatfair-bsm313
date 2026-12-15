"use strict";
// Ek özellikler: adalet puanı ekranları, boşalınca haber ver, yer önerisi, yoğunluk haritası,
// giriş panosu, telefona kurulum ve bildirimler. Ortak veriler uygulama.js'ten gelir.

const ogrenciMi = () => !!oturum && !yonetici();
const suan = (yer, an = simdi()) => yerRezleri(yer).find(r => r.bas <= an && r.bit > an);
const sandalyeDolu = yer => (yer === PILOT && durum() !== "bos") || !!suan(yer);
const kisaYer = yer => { const [, , m, c] = yer.split("."); return `${yerAdi(yer).split(" · ")[1]} · Masa ${m} · Sandalye ${c}`; };

// ---------- bildirim (sekme arka plandayken de görünsün) ----------
function bildirimIzni() {
  if ("Notification" in window && Notification.permission === "default") Notification.requestPermission().catch(() => {});
}
async function bildir(baslik, metin) {
  mesaj(`${baslik}: ${metin}`, "basari");
  navigator.vibrate?.([200, 100, 200]);
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const secenek = { body: metin, icon: "icon-192.png" };
  try {
    const kayitli = await navigator.serviceWorker?.getRegistration();
    if (kayitli) await kayitli.showNotification(baslik, secenek); else new Notification(baslik, secenek);
  } catch (e) { /* bildirim gösterilemezse ekrandaki uyarı yeterli */ }
}

// ---------- adalet puanı ----------
function puanCiz() {
  if (!oturum) return;
  if (ogrenciMi()) {
    const { puan, hareketler } = adaletPuani(oturum.kim), h = puanHakki(puan);
    $("pPuan").textContent = `Adalet puanı ${puan} · ${h.ad}`;
    $("pPuan").className = `p-puan ${h.sinif}`;
    $("puanSayi").textContent = puan;
    $("puanRozet").textContent = h.ad;
    $("puanRozet").className = `etiket ${h.sinif}`;
    $("puanDolu").style.width = `${puan}%`;
    $("puanDolu").className = h.sinif;
    $("puanHak").textContent = h.rez
      ? `Hakkınız: aynı anda ${h.rez} rezervasyon, en fazla ${h.gun} gün ileriye.`
      : "Şu an yeni rezervasyon yapamazsınız. Eski cezalar 30 günü doldurdukça puanınız geri gelir.";
    const liste = hareketler.slice(-5).reverse().map(x => {
      const li = el("li");
      li.append(el("b", x.fark > 0 ? "arti" : "eksi", x.fark > 0 ? `+${x.fark}` : `−${-x.fark}`), el("span", "", OLAY[x.olay]), el("time", "", gunSaat(x.zaman / 1000)));
      return li;
    });
    $("puanListe").replaceChildren(...(liste.length ? liste : [el("li", "bos-yazi", "Puanınızı değiştiren bir hareket yok.")]));
  } else {
    const kisiler = [...new Set(kayitlar.map(x => x.kim).filter(k => k && /\(\w{3}\)$/.test(k) && !k.startsWith("Yönetici")))]
      .map(k => ({ k, puan: adaletPuani(k).puan })).sort((a, b) => a.puan - b.puan).slice(0, 20);
    const govde = $("puanTablo");
    govde.replaceChildren();
    for (const x of kisiler) { const h = puanHakki(x.puan); hucreler(govde, [x.k, x.puan, el("span", `etiket ${h.sinif}`, h.ad)]); }
    if (!kisiler.length) hucreler(govde, ["Henüz kayıt yok.", "", ""]);
  }
}

// ---------- boşalınca haber ver ----------
let bekleyenler = [], bekleImzasi = "";
const bildirZamani = new Map();          // kayıt kimliği → ne zaman haber verilecek
const sira = x => bekleyenler.filter(y => y.yer === x.yer && y.zaman < x.zaman).length + 1;
async function bekleyenOku() {
  const v = (await istek("/seatfair/bekleyen")) || {};
  const eski = Date.now() - 12 * 3600e3;
  bekleyenler = Object.entries(v).map(([id, b]) => ({ id, ...b })).filter(b => b.zaman > eski && b.yer);
  bekleCiz();
}
async function bekleVazgec(id) {
  await istek(`/seatfair/bekleyen/${id}`, "DELETE");
  bildirZamani.delete(id);
  await bekleyenOku();
}
function bekleCiz() {
  if (!oturum) return;
  const benim = ogrenciMi() ? bekleyenler.filter(b => b.kim === oturum.kim) : [];
  // açık sandalye penceresindeki düğme
  const btn = $("bekleBtn");
  const kayitli = acikYer && benim.find(b => b.yer === acikYer);
  const benimSandalyem = acikYer && (suan(acikYer)?.kim === oturum.kim || (acikYer === PILOT && benimMi()));
  btn.hidden = !acikYer || !ogrenciMi() || benimSandalyem || (!kayitli && !sandalyeDolu(acikYer));
  if (!btn.hidden) btn.textContent = kayitli ? `Sıradasınız (${sira(kayitli)}.) · Vazgeç` : "Boşalınca haber ver";
  // kütüphane sayfasındaki liste
  const imza = benim.map(b => b.id + sira(b)).join();
  if (imza === bekleImzasi) return;
  bekleImzasi = imza;
  $("beklePanel").hidden = !benim.length;
  $("bekleListe").replaceChildren(...benim.map(b => {
    const kart = el("div", "rez-kart"), bilgi = el("div", "rez-bilgi");
    bilgi.append(el("b", "", kisaYer(b.yer)), el("small", "", `Sıranız: ${sira(b)}`));
    const vazgec = el("button", "dugme gri", "Vazgeç");
    vazgec.onclick = calistir(() => bekleVazgec(b.id));
    kart.append(bilgi, vazgec);
    return kart;
  }));
}
$("bekleBtn").onclick = calistir(async () => {
  const yer = acikYer, kayitli = bekleyenler.find(b => b.kim === oturum.kim && b.yer === yer);
  if (kayitli) return bekleVazgec(kayitli.id);
  if (bekleyenler.filter(b => b.kim === oturum.kim).length >= 3) return mesaj("En fazla 3 yer için sıraya girebilirsiniz.", "uyari");
  bildirimIzni();
  await istek("/seatfair/bekleyen", "POST", { yer, kim: oturum.kim, zaman: { ".sv": "timestamp" } });
  mesaj("Sıraya alındınız. Yer boşalınca haber vereceğiz.", "basari");
  await bekleyenOku();
});
function bekleKontrol() {
  if (!ogrenciMi() || !rezHazir || !masa.durum) return;
  for (const b of bekleyenler.filter(b => b.kim === oturum.kim)) {
    if (sandalyeDolu(b.yer)) { bildirZamani.delete(b.id); continue; }
    if (!bildirZamani.has(b.id)) bildirZamani.set(b.id, Date.now() + (sira(b) - 1) * 60000);
    if (Date.now() < bildirZamani.get(b.id)) continue;
    bildirZamani.delete(b.id);
    bekleyenler = bekleyenler.filter(y => y.id !== b.id);
    istek(`/seatfair/bekleyen/${b.id}`, "DELETE").catch(() => {});
    bildir("Yer boşaldı", kisaYer(b.yer));
    bekleCiz();
  }
}
// kendi süren dolmak üzereyken (son 2 dakika) bir kez hatırlat
let hatirlatilan = 0;
function sureHatirlat() {
  if (!benimMi() || !["mola", "bekliyor", "bekleme"].includes(durum()) || !masa.bitis || hatirlatilan === masa.bitis) return;
  const kalanSn = masa.bitis - simdi();
  if (kalanSn > 120 || kalanSn < 1) return;
  hatirlatilan = masa.bitis;
  bildir("Süreniz doluyor", `${kalanSn} saniye içinde sandalyeye oturun.`);
}

// ---------- bana yer öner ----------
$("onerBtn").onclick = () => {
  const k = secilenKat(), s = secilenSalon(), sa = $("sSaat").value, tercih = $("oTercih").value;
  const bugun = $("sGun").selectedIndex === 0;
  const bas = sa === "" ? (bugun ? Math.ceil((simdi() + 1) / 900) * 900 : gunBasi($("sGun").value) + 9 * 3600) : gunBasi($("sGun").value) + Number(sa) * 3600;
  if (bas < simdi() - 59) return mesaj("Geçmiş bir saat seçtiniz.", "uyari");
  const bit = bas + 3600;
  const cakisir = yer => yerRezleri(yer).some(r => bas < r.bit && bit > r.bas) || (yer === PILOT && durum() !== "bos" && bas < simdi() + 3600);
  const adaylar = [];
  for (let m = 1; m <= 8; m++) {
    const masadaki = [1, 2, 3, 4].filter(c => cakisir(`${k}.${s}.${m}.${c}`)).length;
    for (let c = 1; c <= 4; c++) {
      const yer = `${k}.${s}.${m}.${c}`;
      if (cakisir(yer)) continue;
      const pencere = m <= 4, kose = [1, 4, 5, 8].includes(m);
      let puan = masadaki * 10;
      if (tercih === "sakin") puan += kose ? 0 : 3;
      if (tercih === "pencere") puan += pencere ? 0 : 50;
      if (tercih === "giris") puan += pencere ? 50 : 0;
      adaylar.push({ yer, m, c, masadaki, pencere, kose, puan });
    }
  }
  if (!adaylar.length) return mesaj("Bu salonda o saatte boş sandalye kalmadı. Başka bir salon ya da saat deneyin.", "uyari");
  const x = adaylar.sort((a, b) => a.puan - b.puan)[0];
  yerAc(x.yer);
  const neden = [x.masadaki ? `masada ${x.masadaki} kişi var` : "masada kimse yok", x.pencere ? "pencere tarafı" : "girişe yakın", x.kose ? "köşe masa" : ""].filter(Boolean).join(", ");
  $("yerNeden").textContent = `Öneri: ${neden}. Saati kontrol edip “Rezerve Et”e basın.`;
  $("yerNeden").hidden = false;
  bekleCiz();
};

// ---------- yoğunluk haritası ----------
const GUNLER = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
const SAATLER = Array.from({ length: 16 }, (_, i) => i + 8);
const TEMEL = [15, 30, 48, 62, 55, 66, 80, 84, 76, 64, 55, 52, 46, 38, 26, 15];
const GUN_KATSAYI = [1, .98, 1.02, .97, .85, .55, .62];
const SALON_KATSAYI = [1, .9, .74, .82, .6, .68];
const salonlar = () => Object.entries(KATLAR).flatMap(([kat, l]) => l.map(s => `${kat} · ${s}`));
// gerçek veri henüz yetersiz: aynı girdiye hep aynı sonucu veren örnek (simülasyon) eğri
function ornekDoluluk(gun, saatNo, salon) {
  const oynama = Math.sin((gun + 1) * 12.9898 + saatNo * 4.1414 + salon * 7.7) * 5;
  return Math.round(Math.min(98, Math.max(3, TEMEL[saatNo - 8] * GUN_KATSAYI[gun] * SALON_KATSAYI[salon] + oynama)));
}
const gunSirasi = d => (d.getDay() + 6) % 7;              // Pazartesi = 0
function yogunlukCiz() {
  if (!oturum || location.hash !== "#yogunluk") return;
  const gercek = $("yKaynak").value === "gercek", salon = Number($("ySalon").value), gun = Number($("yGun").value);
  const baslayan = gercek ? kayitlar.filter(x => ["oturum_basladi", "rez_basladi"].includes(x.olay) && x.zaman) : [];
  const deger = (g, s) => gercek
    ? baslayan.filter(x => { const d = new Date(x.zaman); return gunSirasi(d) === g && d.getHours() === s; }).length
    : ornekDoluluk(g, s, salon);
  const tablo = SAATLER.map(s => GUNLER.map((_, g) => deger(g, s)));
  const tepe = gercek ? Math.max(1, ...tablo.flat()) : 100;
  $("ySalon").disabled = gercek;
  $("yUyari").textContent = gercek
    ? `Pilot sandalyede kaydedilen ${baslayan.length} oturum başlangıcı. Hücredeki sayı o gün ve saatteki oturum adedidir.`
    : "Bu harita örnek veridir (simülasyon). Gerçek kullanım verisi biriktikçe tahmin bu verilerden hesaplanacak.";
  const bas = el("tr");
  bas.append(el("th", "", "Saat"), ...GUNLER.map((g, i) => el("th", i === gun ? "secili" : "", g)));
  const satirlar = SAATLER.map((s, i) => {
    const tr = el("tr");
    tr.append(el("th", "", `${iki(s)}:00`), ...tablo[i].map((v, g) => {
      const oran = v / tepe, td = el("td", `${g === gun ? "secili" : ""}${oran > .5 ? " koyu" : ""}`, gercek ? (v || "") : `${v}`);
      td.style.backgroundColor = `rgba(13,74,138,${(oran * .92 + .04).toFixed(2)})`;
      td.title = `${GUNLER[g]} ${iki(s)}:00 · ${gercek ? `${v} oturum` : `%${v} dolu`}`;
      return td;
    }));
    return tr;
  });
  $("isi").replaceChildren(bas, ...satirlar);
  const kolon = tablo.map(x => x[gun]);
  const enCok = Math.max(...kolon), enAz = Math.min(...kolon), saatte = v => `${iki(SAATLER[kolon.indexOf(v)])}:00`;
  const simdikiSaat = new Date().getHours(), i = SAATLER.indexOf(simdikiSaat);
  $("yOzet").textContent = gercek
    ? (enCok ? `${GUNLER[gun]} günü en çok oturum ${saatte(enCok)} saatinde (${enCok}).` : `${GUNLER[gun]} günü için henüz kayıt yok.`)
    : `${GUNLER[gun]}: en yoğun ${saatte(enCok)} (%${enCok}), en sakin ${saatte(enAz)} (%${enAz}).${i >= 0 ? ` Bu saatte tahmini doluluk %${kolon[i]}.` : ""}`;
}
$("ySalon").replaceChildren(...salonlar().map((s, i) => new Option(s, i)));
$("yGun").replaceChildren(...["Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi", "Pazar"].map((g, i) => new Option(g, i)));
$("yGun").value = gunSirasi(new Date());
for (const id of ["yKaynak", "ySalon", "yGun"]) $(id).onchange = yogunlukCiz;

// ---------- giriş panosu (?pano=1) ----------
function panoCiz() {
  const an = new Date();
  $("panoSaat").textContent = an.toLocaleTimeString("tr-TR", { hour:"2-digit", minute:"2-digit" });
  $("panoTarih").textContent = an.toLocaleDateString("tr-TR", { day:"numeric", month:"long", weekday:"long" });
  if (!rezHazir) return;
  let toplam = 0;
  const kartlar = Object.entries(KATLAR).flatMap(([kat, liste], k) => liste.map((salon, s) => {
    let bos = 0;
    for (let m = 1; m <= 8; m++) for (let c = 1; c <= 4; c++) if (!sandalyeDolu(`${k}.${s}.${m}.${c}`)) bos++;
    toplam += bos;
    const kart = el("div", "pano-salon"), cubuk = el("div", "puan-cubuk"), dolu = el("i", bos > 8 ? "yesil" : bos > 0 ? "turuncu" : "kirmizi");
    dolu.style.width = `${(32 - bos) / 32 * 100}%`;
    cubuk.append(dolu);
    kart.append(el("small", "", kat), el("strong", "", salon), el("b", "", bos), el("span", "", "boş / 32"), cubuk);
    return kart;
  }));
  $("panoSalonlar").replaceChildren(...kartlar);
  $("panoBos").textContent = toplam;
  const d = durum();
  $("panoPilot").textContent = { bos:"Boş", bekliyor:"Oturması bekleniyor", dolu:"Dolu", mola:"Molada", bekleme:"Ayrıldı, bekleniyor" }[d];
  $("panoPilot").className = `etiket buyuk ${d === "bos" ? "yesil" : d === "mola" || d === "bekleme" ? "turuncu" : "kirmizi"}`;
}
async function panoOku() {
  await Promise.all([oku(), rezOku()]);
  const v = Object.values((await istek("/seatfair/duyurular")) || {}).filter(d => !d.hedef).sort((a, b) => (b.zaman || 0) - (a.zaman || 0))[0];
  $("panoDuyuru").textContent = v ? `${v.baslik}: ${v.metin}` : "Duyuru yok.";
  panoCiz();
}
if (PANO) {
  $("pano").hidden = false;
  document.title = "Giriş Panosu · SeatFair";
  if (window.QRCode) new QRCode($("panoQr"), { text: location.href.split(/[?#]/)[0], width: 120, height: 120 });
  panoCiz();
  panoOku().catch(() => {});
  setInterval(() => panoOku().catch(() => {}), 4000);
}

// ---------- telefona kurulum ----------
let kurIstegi = null;
const kurulu = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
const iosMu = /iphone|ipad|ipod/i.test(navigator.userAgent);
addEventListener("beforeinstallprompt", e => { e.preventDefault(); kurIstegi = e; $("kurBtn").hidden = false; });
addEventListener("appinstalled", () => { $("kurBtn").hidden = true; mesaj("Uygulama ana ekrana eklendi.", "basari"); });
if (iosMu && !kurulu) $("kurBtn").hidden = false;
$("kurBtn").onclick = async () => {
  bildirimIzni();
  if (kurIstegi) { kurIstegi.prompt(); await kurIstegi.userChoice; kurIstegi = null; $("kurBtn").hidden = true; return; }
  diyalogGoster({ baslik:"Ana ekrana ekle", metin:"Safari'de alttaki Paylaş düğmesine basın, sonra “Ana Ekrana Ekle”yi seçin.", tamam:"Anladım", tur:"bilgi", tek:true });
};
if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});

// ---------- ortak çizim ----------
function ekCiz() {
  if (!oturum) return;
  hepsi("[data-ogrenci]").forEach(e => e.hidden = yonetici());
  puanCiz();
  bekleCiz();
  yogunlukCiz();
}
// sandalye penceresi elle açıldığında eski öneri açıklaması görünmesin
$("plan").addEventListener("click", () => { $("yerNeden").hidden = true; bekleCiz(); }, false);
$("yerKapat").addEventListener("click", () => { $("yerNeden").hidden = true; });
setInterval(() => { if (!oturum) return; bekleKontrol(); bekleCiz(); sureHatirlat(); }, 1000);
setInterval(() => { if (oturum) bekleyenOku().catch(() => {}); }, 4000);
ekCiz();
if (oturum) bekleyenOku().catch(() => {});
window.addEventListener("hashchange", () => { $("yerNeden").hidden = true; });
