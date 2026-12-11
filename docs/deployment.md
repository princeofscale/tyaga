# Выпуск Тяги

## Веб-версия (Cloudflare)

Локальная разработка использует `wrangler.jsonc` и `server/local.ts`. Рабочий сайт использует [wrangler.production.jsonc](../wrangler.production.jsonc) и `server/cloud.ts`. Node-сборка для тестов в `dist/server` не является точкой входа для публикации.

1. Войти в Wrangler (`npx wrangler login`) и сверить аккаунт, Worker и привязанную D1 с production-конфигурацией. Имя Worker и базы у локальной и боевой конфигурации может совпадать; сверяйте именно идентификаторы.

   ```bash
   npx wrangler whoami --config wrangler.production.jsonc
   npx wrangler d1 info DB --config wrangler.production.jsonc
   ```

2. Перед сборкой сохранить отдельно текущую пару `tyaga.apk` и `app-version.json`, если она опубликована на сайте. Vite очищает `dist/client`. После сборки восстановить пару в `dist/client`, если нет нового подписанного APK. Проверить соответствие APK метаданным и SHA-256. Это также сохраняет канал обновления для старых APK, которые ещё не проверяют GitHub.
3. Перед изменениями D1 проверить текущую схему и журнал миграций, сохранить приватный экспорт или точку восстановления Time Travel. Не импортировать локальную или тестовую базу в production. Накатывать только недостающие миграции. Не изменять уже опубликованные файлы миграций; следующий SQL-файл получает новый номер.
4. Выполнить [проверки](../README.md#проверки), собрать проект, вернуть пару APK/метаданных при необходимости и выполнить пробный деплой:

   ```bash
   npm run deploy:cloud:check
   ```

5. После сверки цели и резервной копии при необходимости выполнить `npm run db:migrate:cloud`, затем `npm run deploy:cloud`. Это отдельные команды: деплой не запускает сборку, миграции или копирование APK. Проверить сайт, загрузку ресурсов, вход и, если публикуется APK, его скачивание.

Фоновые уведомления об отдыхе на вебе требуют HTTPS, разрешения браузера, миграции [`0016_rest_push.sql`](../drizzle/0016_rest_push.sql) и привязки `REST_TIMER_DO` в Worker. Не заменяйте VAPID-ключ без необходимости: старые подписки перестанут работать.

## Android

Понадобятся JDK 21, Android SDK Platform 36 и Build Tools 36.0.0. Для подключения к облаку скопируйте [`.env.device.example`](../.env.device.example) в `.env.device` и задайте `VITE_CLOUD_URL`. Для автономной сборки облако не нужно. `.env.device` не коммитится.

```bash
npm run build:android
(cd android && ./gradlew assembleDebug testDebugUnitTest)
```

Для подписанной локальной сборки задайте `TYAGA_KEYSTORE_FILE`, `TYAGA_KEYSTORE_PASSWORD`, `TYAGA_KEY_ALIAS` и `TYAGA_KEY_PASSWORD`, а затем выполните `(cd android && ./gradlew assembleRelease)`. Обновление установленного приложения требует того же ключа подписи и большего `versionCode`. Если APK нужно опубликовать на сайте, после веб-сборки `node scripts/copy-apk.mjs` положит APK и метаданные в `dist/client`. Не публикуйте debug-сборку в канале для пользователей.

### GitHub Releases

[Android Release APK](../.github/workflows/android-release.yml) запускается при пуше в `main` или вручную из `main`. Релиз публикуется только после проверки подписи, версии и файлов `tyaga.apk` и `app-version.json`; этот процесс не обновляет сайт и D1.

Секреты Actions: `TYAGA_KEYSTORE_BASE64`, `TYAGA_KEYSTORE_PASSWORD`, `TYAGA_KEY_ALIAS`, `TYAGA_KEY_PASSWORD`. Переменная `TYAGA_SIGNING_CERT_SHA256` содержит SHA-256 сертификата исходной подписи (из `apksigner verify --print-certs /путь/к/прежнему.apk`). Не загружайте ключ или пароли в репозиторий. При отсутствии или несовпадении подписи публикация останавливается.

Новые версии приложения проверяют GitHub Releases и, если настроено облако, его `/app-version.json`. Старые APK, которые проверяют только облако, можно обновить подписанным APK вручную или опубликовать такую же подписанную пару на прежнем сайте.
