# Saddle — Manuel Test ve Doğrulama Rehberi

Bu rehber, eklentiyi gerçek Chrome üzerinde yükleyip desteklenen sohbet sitelerinde (`chatgpt.com`, `chat.openai.com`, `gemini.google.com`, `claude.ai`, `aistudio.google.com`) doğrulamanız için hazırlanmıştır.

> **Önemli**: Otomatik testler yalnızca `test/mock-hosts/` altındaki yerel sahte sayfalarda çalıştırılmıştır. Gerçek sitelerin DOM yapısı sık değiştiği için aşağıdaki **Tanılama (Diagnostics)** adımları mutlaka çalıştırılmalıdır.

## 1. Derleme ve Eklentiyi Yükleme

1. Proje dizininde üretim paketini oluşturun:
   ```bash
   npm run build
   ```
2. Chrome tarayıcısında `chrome://extensions` sayfasını açın.
3. Sağ üstten **Geliştirici modu (Developer mode)** anahtarını açın.
4. **Paketlenmemiş öğe yükle (Load unpacked)** düğmesine tıklayıp proje içindeki `dist/` klasörünü seçin.
5. Uzantı listesinde **Saddle** göründüğünü doğrulayın. İsterseniz araç çubuğuna sabitleyin.

## 2. Aktivasyon ve Kısayol Kontrolü

Desteklenen sitelerden birini açın (ör. `https://chatgpt.com/`):

1. Sayfa yüklendikten sonra sağ üstte **"Saddle açılsın mı?"** bildirimi görünmelidir.
2. Düğmeleri kontrol edin: **Aç**, **Şimdi değil**, **Bu sitede hep aç**, **Bu sitede bir daha sorma**.
3. **Aç** düğmesine basın; tam ekran Saddle arayüzü açılmalı, alttaki sayfa kaydırılmamalıdır.
4. `Esc` tuşunun arayüzü **kapatmadığını** doğrulayın.
5. Araç çubuğundaki Saddle simgesi veya `Alt+Shift+S` kısayolu ile arayüzün açılıp kapandığını test edin.
6. Arayüz açıkken `/` gibi site kısayollarının alttaki sayfaya sızmadığını kontrol edin.

## 3. Her Gerçek Site İçin Tanılama (Diagnostics) ve Test Pingi

Aşağıdaki adımları **ChatGPT**, **Gemini**, **Claude** ve **Google AI Studio** için ayrı ayrı tekrarlayın (siteye giriş yapmış ve yeni bir sohbet açmış olun):

1. Saddle açıkken sol menüden **Ayarlar (⚙)** -> **Tanılama** sekmesine geçin.
2. Seçici tablosunu inceleyin:
   - `composer`: **Bulundu** olmalı.
   - `sendButton`: **Bulundu** olmalı (bazı sitelerde metin yazılana kadar devre dışı olabilir).
   - `assistantMessage` ve `messageContainer`: varsa eşleşme sayısını görün.
   - `loginWall`, `rateLimitBanner`, `captchaGate`, `errorBanner`: normal durumda **Bulunamadı** olmalıdır.
3. **Test pingi gönder** düğmesine tıklayın.
   - Eklenti alttaki sohbete `ping` yazıp göndermeli, yanıt tamamlanana kadar beklemeli ve raporda şu 6 aşamayı göstermelidir:
     `composer_found` -> `text_injected` -> `sent` -> `generation_detected` -> `completion_detected` -> `reply_read`.
4. **Raporu kopyala** düğmesine basın.

## 4. Klasör Bağlama ve Gerçek Görev Testi

1. Test için masaüstünde boş bir klasör oluşturun (ör. `saddle-smoke-test`).
2. Saddle içinde **Klasör seç** / **Yeni proje** düğmesine tıklayıp bu klasörü seçin ve yazma iznini onaylayın.
3. Onay modunu **Sor** olarak bırakın.
4. Mesaj kutusuna basit bir görev yazın: `Basit bir index.html ve styles.css oluştur.` ve `Enter` ile gönderin.
5. Model yanıtı bitince **Değişiklikleri onayla** kutusunun açıldığını ve fark (diff) satırlarının göründüğünü doğrulayın.
6. **Tümünü uygula** düğmesine tıklayın.
7. Sağ paneldeki **Dosyalar**, **Görüntüleyici**, **Fark** ve **Önizleme** sekmelerini kontrol edin; klasörde gerçekten dosyaların oluştuğunu doğrulayın.
8. **Geri al** düğmesine basıp son işlemin geri alındığını doğrulayın.

## 5. Bir Sorun Çıkarsa Geri Göndermeniz Gereken Bilgiler

Bir sitede gönderme, bekleme, yanıt okuma veya seçici hatası yaşarsanız lütfen şu bilgileri kopyalayıp paylaşın:

1. **Tanılama raporu**: Ayarlar -> Tanılama -> **Raporu kopyala** çıktısının tamamı.
2. **Başarısız aşama**: Test pinginde hangi aşama `fail` oldu (`composer_found`, `text_injected`, `sent`, `generation_detected`, `completion_detected`, `reply_read`).
3. **DevTools Öğe İncele (Inspect) çıktısı** (yalnızca eksik olan öğe için):
   - Alttaki gerçek sohbet kutusunun / gönder düğmesinin / durdur düğmesinin / son asistan mesajının HTML etiketini ve `data-*`, `aria-label`, `role` özniteliklerini sağ tık -> Copy -> Copy outerHTML (yalnızca ilgili küçük düğme veya kapsayıcı) olarak paylaşın.
4. **Hata mesajı**: Saddle içinde görünen kırmızı hata/engelleyici bandının tam metni ve varsa Chrome DevTools Console çıktısı.
