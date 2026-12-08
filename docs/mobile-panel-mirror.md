# Mobil panel aynası (`/v1/mobile/panel/{path}`)

Mobil uygulama, izin verilen panel uçlarını `/v1/mobile/panel/{path}` üzerinden
çağırır. Örneğin `GET /v1/mobile/panel/services?limit=20`, mevcut
`GET /v1/services?limit=20` işleyicisini çalıştırır. BFF adresi
`/api/v1/mobile/panel/services?limit=20` olur.

## Sözleşme

* `Authorization: Bearer <aud=mobile JWT>` ve desteklenen
  `X-Mobile-Api-Version` zorunludur. Panel/portal token'ı 403
  `REALM_FORBIDDEN`, eksik veya desteklenmeyen API sürümü 426
  `MOBILE_API_VERSION_UNSUPPORTED` döndürür.
* Metot, query, gövde, yanıt ve izinler panel ucuyla aynıdır. Aktif organizasyon,
  marka, üyelik, feature flag ve step-up kontrolleri korunur; ayna ek yetki vermez.
  Step-up isteyen uçlar geçerli kullanıcı grant'i olmadan yine reddedilir.
* Uygulama sürüm kapısı (`X-App-Version`, TEC-236) yol değişmeden önce çalışır.
  Organizasyon seçimi ve oturum işlemleri mevcut `/v1/mobile/auth/*` uçlarındadır.
* OpenAPI'de panel ucunun şeması kullanılır; ayna yolları ayrı ayrı çoğaltılmaz.

## İzin verilen önekler

`services`, `service-pdfs`, `warranty-certificates`, `customers`, `vehicles`,
`warranties`, `warranty-claims`, `orders`, `quotes`, `stock`, `stock-transfers`,
`warehouse`, `measurements`, `reports`, `search`, `notifications`, `appointments`,
`catalog`, `vehicle-catalog`, `plate-formats`, `performance`, `tasks`, `leads`,
`pricing`, `certificates`, `photo-standard`, `service-catalog`, `geo`,
`announcements`, `stats`, `delivery-methods`, `certificate-warnings`, `einvoices`, bayi satış
uçları `dealer-prices`, `product-sales`, `purchases`, `suppliers` (TEC-958;
accounting + dealer_accounting modülü ve sırasıyla `dealer_pricing.write`,
`product_sales.write`, `purchases.write`, `suppliers.manage`) ve iki segmentli
`tenant/organizations`, `tenant/modules`, `tenant/pricing`, `accounting/cari`,
`accounting/entries`, `accounting/categories`, `accounting/disputes` (TEC-957).

TEC-960: `campaigns`, `consents` ve `/v1/ai` altından yalnızca `ai/status`,
`ai/conversations`, `ai/actions` (asistan sohbeti, SSE) ile `ai/pending-actions`
(onay kuyruğu). `ai/usage` ve diğer `ai/*` yolları kapalıdır; portal aynası
(`/v1/mobile/portal/*`) `ai`'yı reddetmeye devam eder.

TEC-1216 (çapraz kayıt): `tenant/users` (yalnız `GET tenant/users/{uuid}/summary`,
`members.read` kapsamı). Organizasyon özeti `tenant/organizations/{uuid}/summary`
ve sözleşme listesi `GET contracts` mevcut önekler altında açıktır.

Önek ve alt yolları tam segment sınırında eşleşir (`ordersx` eşleşmez).
Diğer tüm önekler 404 `NOT_FOUND` döndürür; `auth`, `platform`, `portal`,
`public`, `mobile`, `oauth`, `realtime`, `ai`, `impersonation` ve yukarıdakiler dışındaki
`accounting/*` alt yolları (`accounts`, `reports`, `exports`, `collections`, `payments`,
`opening-balances`) aynaya açık değildir. Kodda tek liste `middleware.MobilePanelMirrorPrefixes` olur.

TEC-1044: `features` ve `accounting/reports/pnl` önek değil tam yol olarak açıktır
(`middleware.mobilePanelMirrorExactPaths`). Alt yolları, yani `features/{key}/request` ve
`accounting/reports/pnl/export`, ile diğer `accounting/reports/*` raporları kapalıdır.

Kredi tanımları: `credit-rules/quote` de tam yol olarak açıktır. Mobil "Ürün ekle" ekranı,
bir barkodun seçilen parçalar için düşeceği krediyi bununla gösterir. Kredi kuralları
(`credit-rules`, `credit-rules/{uuid}`), `credit-settings` ve `car-body-types` kapalıdır.
