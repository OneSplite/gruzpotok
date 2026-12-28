# Запуск ГрузПоток на VPS через Termius

Подойдёт VPS с Ubuntu 22.04 или 24.04 и доступом `root` или `sudo` через SSH. Направьте DNS A-запись домена на IP сервера и откройте входящие порты TCP 80 и 443 для HTTPS. Сохраните доступ по SSH. Серверу потребуется исходящий доступ к APT, npm, Let's Encrypt и Telegram API. Подготовьте email для сертификата и токен бота от `@BotFather`.

## Загрузка кода частями до 400 КБ

Каталог `termius/` содержит архив кода сайта, разбитый на части не больше 400 КБ (подробности — в `termius/README.md`):

- `termius/sftp/` — 22 бинарные части, `SHA256SUMS` и `assemble.sh` для загрузки через SFTP;
- `termius/paste/` — 30 текстовых частей для вставки в терминал без SFTP.

Загрузите файлы одного из вариантов в `~/gruzpotok-parts/` и выполните `bash ~/gruzpotok-parts/assemble.sh`. Скрипт проверит контрольные суммы, склеит архив и распакует код в `~/gruzpotok-parts/gruzpotok-src`, после чего запустите `sudo bash ~/gruzpotok-parts/gruzpotok-src/deploy-vps.sh`.

## Установка через JSON

1. В Termius подключитесь к серверу. Через SFTP загрузите `gruzpotok-vps.json` в домашний каталог пользователя, под которым подключились.
2. Откройте SSH-терминал Termius и выполните команды ниже. Для распаковки используется Perl с модулями из стандартного пакета Ubuntu. Если команды `perl` нет, установите пакет `perl` через `sudo apt-get install perl`.

```bash
cd ~
perl -MJSON::PP -0777 -ne 'print decode_json($_)->{extractor}' gruzpotok-vps.json > unpack-gruzpotok.pl &&
perl unpack-gruzpotok.pl gruzpotok-vps.json gruzpotok-src &&
sudo bash gruzpotok-src/deploy-vps.sh
```

Если подключились как `root`, последнюю команду выполните без `sudo`. Распаковка создаёт новый каталог `gruzpotok-src` и проверяет контрольную сумму каждого файла. Для обновления укажите новое имя каталога в последних двух строках команд.

3. Введите домен, email и токен Telegram-бота по запросу установщика. Токен вводится скрыто и сохраняется в `/etc/gruzpotok/bot.env` с доступом только для `root`. Установщик соберёт веб-кабинет, настроит Nginx и HTTPS, снимет вебхук бота для получения обновлений через polling и запустит бота как службу systemd.
4. Откройте сайт по HTTPS. В Telegram откройте своего бота и отправьте `/start`. Чтобы добавить кнопку кабинета в меню бота, укажите HTTPS-адрес сайта в BotFather через `/setmenubutton`.

## Проверка и обновление

```bash
sudo systemctl status gruzpotok-bot
sudo journalctl -u gruzpotok-bot -f
```

Для обновления загрузите новый JSON, распакуйте его в новый каталог и снова запустите установщик. Данные Telegram-бота сохранятся в `/var/lib/gruzpotok/freight.sqlite`. По умолчанию публикации и подписки веб-кабинета хранятся в браузере. Веб-кабинет и бот используют отдельные списки заявок и маршрутов.
