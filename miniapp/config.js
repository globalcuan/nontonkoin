/*
 * Konfigurasi NontonKoin Mini App
 * --------------------------------
 * Isi file ini saja yang perlu diubah saat bot dan iklan sudah siap.
 *
 * PENTING — status saat ini: PRATINJAU.
 * - Belum ada backend, jadi saldo koin hanya tersimpan di HP pengguna
 *   (localStorage) dan bisa diubah siapa pun. Koin ini BELUM uang dan
 *   BELUM bisa ditarik.
 * - Zone Monetag 12492045 yang terpasang di situs adalah In-Page Push
 *   untuk website. Format itu tidak punya callback "iklan selesai",
 *   jadi tidak bisa dipakai memberi koin. Monetag punya produk terpisah
 *   untuk Telegram Mini App (Rewarded Interstitial / Rewarded Popup)
 *   dengan zone dan SDK sendiri — lihat README.md.
 * - Angka koin di bawah mengikuti konsep situs (check-in 20, referral 100,
 *   minimum tarik 5.000). Sebelum koin dibuat sungguhan, angka ini WAJIB
 *   dihitung ulang dari CPM iklan yang sebenarnya, kalau tidak platform
 *   membayar pengguna lebih besar daripada pendapatan iklannya.
 */
window.NONTONKOIN_CONFIG = {
  // Username bot tanpa @. Ganti bila Julian memilih bot baru khusus NontonKoin.
  botUsername: "Nontonkoinbot",

  // Short name Mini App dari @BotFather (/newapp), misalnya "nontonkoin".
  // Kosong = link referral memakai t.me/<bot>?startapp=... yang hanya jalan
  // bila app ini dijadikan Main Mini App bot tersebut.
  appShortName: "nontonkoin",

  // SDK iklan Monetag untuk Telegram Mini App.
  // Ambil persis dari dashboard Monetag > Telegram Mini Apps > Get SDK.
  // Selama kosong, tombol iklan menjalankan simulasi yang diberi label jelas.
  monetag: {
    sdkSrc: "//libtl.com/sdk.js",
    zoneId: "12511967"    // main zone ID Mini App @Nontonkoinbot, BUKAN 12492045 (zone website)
  },

  rewards: {
    adView: 25,        // koin demo per tontonan selesai
    checkIn: 20,       // bonus check-in harian
    dailyMission: 30,  // check-in + 3 tontonan dalam sehari
    referral: 100      // hanya ditampilkan; pencatatan butuh backend
  },

  dailyAdLimit: 0, // 0 = tanpa batas harian
  missionAdTarget: 3,
  simulationSeconds: 8,
  withdrawMinimum: 5000,

  // URL backend Cloudflare Worker, contoh "https://nontonkoin-api.<akun>.workers.dev".
  // INI satu-satunya saklar saldo sungguhan: terisi = saldo, riwayat,
  // check-in, misi, referral, dan koin iklan semuanya dari server, label
  // demo hilang, dan angka ekonomi (20/50/500, ambang 50.000, koin iklan
  // 35% nilai tayangan) datang dari server. Kosong = pratinjau lokal
  // berlabel demo; localStorage tidak pernah disebut saldo real.
  // Jangan isi sebelum Worker + D1 + postback Monetag benar-benar hidup.
  apiBase: ""
};
