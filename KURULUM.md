# Yangın Tüpü Takip — Android & iOS (v1.48)

## Ne var?
- `src/` : uygulama (v1.47 artifact + Supabase bağlantısı + canlı kamera tarayıcı)
- `android/`, `ios/` : Capacitor 7 yerel projeleri (appId: com.yangintuputakip.app)
- `.github/workflows/android.yml` : her push'ta test APK + (imza varsa) Play için AAB
- `.github/workflows/ios.yml` : elle çalıştırılır; imza bilgileri varsa IPA + TestFlight

## Veritabanı
Supabase projesi: yangin-tupu-takip (ppdjggszrzpiplubnomk, Frankfurt).
Eski kayıtlar taşındı. Kroki resmi taşınamadı → uygulamadan yeniden yükleyin.

## İlk açılış
Uygulama ilk açılışta "İlk kurulum" ekranı gösterir: yönetici e-posta + şifre girin.
Diğer personeli "Hesabım → Kullanıcılar" bölümünden ekleyin.

## GitHub ile derleme
1. GitHub'da boş bir depo açın, bu klasörün içeriğini yükleyin.
2. Actions sekmesi → "Android" iş akışı → çıktı: `app-debug.apk` (telefona doğrudan kurulur).
3. Google Play için Secrets: ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD,
   ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD → çıktı: `app-release.aab`.
4. iOS için Secrets: IOS_CERT_P12_BASE64, IOS_CERT_PASSWORD, IOS_PROFILE_BASE64, IOS_TEAM_ID
   (+ TestFlight için ASC_API_KEY_P8, ASC_KEY_ID, ASC_ISSUER_ID).

## Mağaza hesapları
- Google Play Console: tek seferlik 25 $
- Apple Developer Program: yıllık 99 $

## Yerelde (isteğe bağlı)
npm ci && npm run build && npx cap sync && npx cap open android   # veya ios (Mac)
