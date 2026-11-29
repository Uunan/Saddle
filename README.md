# Saddle

Saddle, ek bir API anahtarı veya ücretli servis kullanmadan tarayıcınızda açık olan yapay zeka sohbet sitelerini yerel bir kodlama ajanının (coding agent) arayüzüne ve motoruna dönüştüren **Manifest V3** Chrome eklentisidir.

## Özellikler

- **Sıfır API, tamamen yerel**: Yalnızca `storage` izni ister; dış ağ isteği, analitik veya uzak kod yoktur.
- **Desteklenen siteler (v1)**: `chatgpt.com`, `chat.openai.com`, `gemini.google.com`, `claude.ai`, `aistudio.google.com`.
- **Tam ekran izole arayüz**: Sol panelde projeler ve oturumlar, ortada sohbet ve eylem kartları, sağ panelde dosya ağacı, salt okunur kod görüntüleyici, fark (diff) görünümü ve kum havuzunda `index.html` canlı önizleme.
- **Güvenli dosya sistemi**: File System Access API üzerinden seçilen klasörle çalışır; `.git/`, `.saddle/`, mutlak yollar, `..` kaçışları, ikili dosyalar ve 1 MB üstü yazımlar engellenir.
- **Yedekleme ve geri alma**: Her yazma/düzenleme/silme öncesinde eski dosya `.saddle/history/` altına yedeklenir; **Geri al** ve **Geçmiş** üzerinden geri döndürülebilir.
- **Onay modları**: **Sor** (varsayılan, fark önizlemeli onay) veya **Otomatik** (hemen uygula, yine de yedekle).
- **Türkçe varsayılan arayüz**: Ayarlar üzerinden Türkçe (`tr`) ve İngilizce (`en`) ile Koyu / Açık / Sistem temaları arasında anlık geçiş.

## Geliştirme ve Komutlar

```bash
npm install
npm run build        # Üretim paketi -> dist/
npm run build:test   # Yerel localhost test paketi -> dist-test/
npm run typecheck    # TypeScript kontrolü
npm run lint         # ESLint ve Trusted Types kuralları
npm run test         # Vitest birim testleri
npm run e2e          # Playwright uzantı E2E testleri (sahte hostlar üzerinde)
npm run verify       # Tüm kontrolleri sırayla çalıştırır
npm run package      # dist/ klasörünü Chrome Web Store için .zip olarak paketler
```

## Kurulum (Geliştirici Modu)

1. `npm run build` komutunu çalıştırın.
2. Chrome'da `chrome://extensions` adresini açın ve **Geliştirici modu**nu açın.
3. **Paketlenmemiş öğe yükle** diyerek `dist/` klasörünü seçin.
4. Ayrıntılı gerçek site test adımları için [docs/MANUAL-TEST.md](docs/MANUAL-TEST.md) dosyasına bakın.
