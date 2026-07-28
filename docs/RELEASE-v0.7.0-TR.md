# DevCourt v0.7.0 sürüm notları

## Düzeltilen kritik problemler

### 1. Büyük vaka context hatası

Önceki davranışta geniş bir SEO vakası tahmini context limitini aşınca Ollama daha başlamadan eleniyordu. v0.7, modeli ve yapılandırılmış context sınırını okuyup güvenli kullanılabilir bütçeyi hesaplar.

- Küçük iş: tek model oturumu
- Büyük düzeltme: sıralı ve sınırlandırılmış batch'ler
- Büyük danışmanlık: önem öncelikli sıkıştırılmış kanıt paketi
- Model yetersizse: açık gerekçe ve uygun fallback

### 2. Provider durum karmaşası

- `Kurulu`, `hazır`, `açık` ve `çevrimdışı` ayrı durumlara ayrıldı.
- Çevrimdışı yerel sağlayıcılar temiz kurulumda kapalı gelir.
- Claude kurulu olsa bile kullanıcı açmadıkça DevCourt prompt göndermez.
- Model testi yalnızca hazır sağlayıcıda etkinleşir.

### 3. Görünmeyen ve kilitlenen işler

- İş başlatıldığında anında Job ID döner.
- Modal kapanır; uygulama kullanılmaya devam eder.
- SSE ile canlı ilerleme, batch, olay ve sonuç güncellenir.
- İptal, retry ve remediation görünürdür.
- Yarım kalan işler yeniden başlatmada `interrupted` olarak kaydedilir.

### 4. Modal ve form hataları

- İçerik viewport'u aşınca modal içi scroll çalışır.
- Focus trap, Escape ile kapatma ve body scroll lock vardır.
- Checkbox, fieldset, label ve yardımcı metin hiyerarşisi düzeltildi.
- Responsive iki kolon dar ekranda tek kolona düşer.

### 5. Tema ve görsel sistem

- Açık, koyu ve sistem teması.
- Tema kontrolü sidebar'ın altında.
- İşletim sistemi teması değişince sistem modu anında güncellenir.
- Animasyonlar `prefers-reduced-motion` tercihini gözetir.
- Durumlar yalnızca renkle değil metin ve ikonla da gösterilir.

## v0.7 bilgi mimarisi

- Genel: Kontrol Merkezi, Projeler
- Çalışma: Denetimler, Vakalar, Düzeltme Stüdyosu, Otomasyonlar
- İçgörü: Fırsatlar, AI Danışman, Mahkeme, Kanıt Defteri
- Yapılandırma: Skill Studio, AI Sağlayıcıları, Politikalar, Entegrasyonlar

## Operasyonel güvenlik

- Source branch yerinde değiştirilmez.
- Kod yazma yalnızca izole workspace'te yapılır.
- Korunan dosya yolları policy kapısından geçer.
- Testler model beyanına değil gerçek komut sonucuna dayanır.
- Otomatik merge ve deploy kapalıdır.
