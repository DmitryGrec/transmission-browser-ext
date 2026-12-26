# Edge Add-ons store listing: Transmission Remote

Text to paste into Partner Center. Each language goes on the **Store listings** page under that
language. The name and short description come from the package (`_locales/*/messages.json`).

## Shared fields (Properties page)

| Field | Value |
|---|---|
| Category | Productivity |
| Privacy policy | Yes, the extension stores the server address, username and password: `https://github.com/DmitryGrec/transmission-browser-ext/blob/main/PRIVACY.md` |
| Website | `https://github.com/DmitryGrec/transmission-browser-ext` |
| Support contact | `https://github.com/DmitryGrec/transmission-browser-ext/issues` |
| Mature content | No |
| Pricing | Free |

**Single purpose description**

```
Remote control for the user's own Transmission BitTorrent server. The extension shows the torrents on that server (progress, speed, status) and lets the user start, pause and remove them, and it sends .torrent files and magnet links the user clicks in the browser to that server, with a choice of file list and download folder. All features serve this one purpose: managing and adding torrents on the user's Transmission server from Edge. It has no other functions, collects no data and talks only to the server address the user enters and, to get a .torrent file the user adds, to the site hosting that file.
```

**Permission justifications**

| Permission | Justification |
|---|---|
| storage | Stores the settings the user enters on the options page (Transmission server address, username, password, allowed download folders, on/off switches) in chrome.storage.sync so they follow the user's Edge profile, the last used download folders in chrome.storage.local, and, in chrome.storage.session, the Transmission RPC session id and the pending "Add torrent" request passed from the background worker to the add dialog, ids of recent downloads, and links the user Ctrl/Shift/Alt+clicked in the last minute, so that their downloads are left alone. None of this is sent anywhere except to the user's own Transmission server. |
| alarms | Refreshes the toolbar badge (number of active downloads, error state) once a minute, and runs a 3-minute safety timer that turns Edge's download bubble back on if the add dialog is closed unexpectedly. |
| contextMenus | Adds an "Add to Transmission…" item to the right-click menu, shown only on links to .torrent files. |
| downloads | When Edge starts downloading a .torrent file, the extension opens its add dialog for that file, reads the downloaded copy and deletes it afterwards so no leftover file stays in the Downloads folder. Also used by the dialog's "Download in browser" fallback button. |
| downloads.ui | Hides Edge's download bubble while the add dialog handles a caught .torrent download, so the user sees only the dialog. It is turned back on as soon as that download is handled, the dialog closes, after 3 minutes, or when the browser starts. |
| cookies | Some sites only serve a .torrent file to logged-in users. When the extension downloads such a file for the add dialog, it reads that site's cookies and sends them only to that same site, exactly as the browser would. Cookies are not stored, logged or sent anywhere else. |
| declarativeNetRequestWithHostAccess | Adds a temporary session rule that sets the Cookie and Referer headers on the extension's own request for a .torrent file, for that one origin only, so the request looks like the browser's and login-protected sites do not refuse it. The rule is removed when the download ends or the dialog closes. |
| Host permission (<all_urls>) and content script | The content script notices the user's clicks on .torrent and magnet links on any page and opens the add dialog instead. The extension needs access to any host to download .torrent files from whichever site hosts them and to reach the user's Transmission server at any address the user enters (home IP, NAS name, seedbox domain). Page content is never read, collected or modified. |

## Images (all in `store/images/`)

| Slot | File | Size |
|---|---|---|
| Extension logo | `logo-128.png` | 128×128 (Edge's minimum; 300×300 recommended, see SUBMISSION.md) |
| Small promotional tile | `promo-small-440x280.png` | 440×280 |
| Large promotional tile | `promo-large-1400x560.png` | 1400×560 |
| Screenshots, in this order | `screenshot-1-popup.png`, `screenshot-2-add-dialog.png`, `screenshot-3-settings.png`, `screenshot-4-languages-dark.png` | 1280×800 |

The same images work for every language. Screenshot 4 deliberately shows the German UI.

---

## English (en-US, default)

**Search terms** (7 max): `transmission` · `torrent` · `magnet` · `bittorrent` · `remote` · `nas` · `seedbox`

**Description**

```
Transmission Remote puts your Transmission BitTorrent server in the Edge toolbar. Check what your home server, NAS or seedbox is doing and add new torrents without opening the web interface.

SEE EVERYTHING AT A GLANCE
• Total download and upload speed
• Every torrent with progress, peers, ETA, ratio and errors
• Filters: All, Active, Downloading, Seeding, Paused
• Start, pause or remove a torrent (optionally with its data) in one click
• The toolbar badge counts active downloads and turns red on errors

ADD TORRENTS IN ONE CLICK
• Click a .torrent or magnet link on any site and an Add dialog opens instead of a download
• See the name, size, tracker, comment and the full file list before adding
• Untick the files you don't want
• Choose the download folder and see the free space left
• Add it started or paused
• Also works for download links that don't end in .torrent and for sites that need you to be logged in
• Right-click a .torrent link and pick "Add to Transmission…"
• Hold Ctrl or Shift while clicking to let Edge handle the link normally

SAFE FOLDERS
You decide which folders inside Transmission's download folder torrents may be saved to. The add dialog only offers those, so nothing ends up anywhere else on your server.

PRIVATE
No account, no analytics, no ads. The extension talks only to your own Transmission server and, when you add a .torrent link, to the site hosting that file. Settings sync between your PCs through your Edge profile.

7 LANGUAGES
English, Deutsch, Español, Français, Português (Brasil), Русский, 简体中文. Light and dark theme.

SETUP
Enter your server's address (for example 192.168.1.10), add a username and password if you use one, and press Test connection. Requires a Transmission server with remote access (RPC) turned on.

About permissions: "Read and change all your data on all websites" is needed to notice clicks on torrent links on any page and to download .torrent files from the site that hosts them. Page content is never read or collected.

Transmission Remote is an independent project and is not affiliated with the Transmission project.
```

---

## Deutsch (de)

**Suchbegriffe**: `transmission` · `torrent` · `magnet` · `bittorrent` · `fernsteuerung` · `nas` · `seedbox`

```
Transmission Remote bringt Ihren Transmission-BitTorrent-Server in die Edge-Symbolleiste. Sehen Sie, was Ihr Heimserver, NAS oder Ihre Seedbox gerade macht, und fügen Sie Torrents hinzu, ohne die Weboberfläche zu öffnen.

ALLES AUF EINEN BLICK
• Gesamte Download- und Upload-Geschwindigkeit
• Jeder Torrent mit Fortschritt, Peers, Restzeit, Verhältnis und Fehlern
• Filter: Alle, Aktiv, Download, Verteilen, Pausiert
• Torrents mit einem Klick starten, pausieren oder entfernen (auf Wunsch samt Daten)
• Das Symbol zeigt die Zahl aktiver Downloads und wird bei Fehlern rot

TORRENTS MIT EINEM KLICK HINZUFÜGEN
• Ein Klick auf einen .torrent- oder Magnet-Link öffnet einen Hinzufügen-Dialog statt eines Downloads
• Name, Größe, Tracker, Kommentar und vollständige Dateiliste vorab sehen
• Unerwünschte Dateien abwählen
• Zielordner wählen und freien Speicher sehen
• Gestartet oder pausiert hinzufügen
• Funktioniert auch mit Download-Links ohne .torrent-Endung und auf Seiten, die eine Anmeldung erfordern
• Rechtsklick auf einen .torrent-Link → „Zu Transmission hinzufügen…“
• Mit gedrückter Strg- oder Umschalttaste klicken, damit Edge den Link normal öffnet

SICHERE ORDNER
Sie legen fest, in welche Ordner innerhalb des Transmission-Download-Ordners gespeichert werden darf. Der Dialog bietet nur diese an.

PRIVAT
Kein Konto, keine Analyse, keine Werbung. Die Erweiterung kommuniziert nur mit Ihrem eigenen Transmission-Server und, wenn Sie einen .torrent-Link hinzufügen, mit der Website, auf der die Datei liegt. Einstellungen werden über Ihr Edge-Profil zwischen Ihren PCs synchronisiert.

EINRICHTUNG
Serveradresse eingeben (z. B. 192.168.1.10), bei Bedarf Benutzername und Passwort, dann „Verbindung testen“. Erfordert einen Transmission-Server mit aktiviertem Fernzugriff (RPC).

Transmission Remote ist ein unabhängiges Projekt und steht in keiner Verbindung zum Transmission-Projekt.
```

---

## Español (es)

**Términos de búsqueda**: `transmission` · `torrent` · `magnet` · `bittorrent` · `remoto` · `nas` · `seedbox`

```
Transmission Remote lleva tu servidor BitTorrent Transmission a la barra de herramientas de Edge. Mira qué está haciendo tu servidor doméstico, NAS o seedbox y añade torrents sin abrir la interfaz web.

TODO DE UN VISTAZO
• Velocidad total de descarga y subida
• Cada torrent con progreso, pares, tiempo restante, ratio y errores
• Filtros: Todos, Activos, Descargando, Compartiendo, En pausa
• Inicia, pausa o quita un torrent (con sus datos si quieres) con un clic
• El icono muestra las descargas activas y se pone rojo si hay errores

AÑADE TORRENTS CON UN CLIC
• Al hacer clic en un enlace .torrent o magnet se abre un diálogo para añadirlo en vez de una descarga
• Nombre, tamaño, tracker, comentario y lista completa de archivos antes de añadir
• Desmarca los archivos que no quieras
• Elige la carpeta de descarga y ve el espacio libre
• Añádelo iniciado o en pausa
• Funciona también con enlaces que no terminan en .torrent y en sitios que requieren iniciar sesión
• Clic derecho en un enlace .torrent → «Añadir a Transmission…»

CARPETAS SEGURAS
Tú decides en qué carpetas dentro de la carpeta de descargas de Transmission se pueden guardar torrents. El diálogo solo ofrece esas.

PRIVADO
Sin cuenta, sin analíticas, sin anuncios. La extensión solo se comunica con tu propio servidor Transmission y, cuando añades un enlace .torrent, con el sitio que aloja ese archivo.

CONFIGURACIÓN
Escribe la dirección del servidor (por ejemplo 192.168.1.10), usuario y contraseña si los usas, y pulsa «Probar conexión». Requiere un servidor Transmission con el acceso remoto (RPC) activado.

Transmission Remote es un proyecto independiente y no está afiliado al proyecto Transmission.
```

---

## Français (fr)

**Termes de recherche** : `transmission` · `torrent` · `magnet` · `bittorrent` · `distant` · `nas` · `seedbox`

```
Transmission Remote place votre serveur BitTorrent Transmission dans la barre d'outils d'Edge. Voyez ce que fait votre serveur, NAS ou seedbox et ajoutez des torrents sans ouvrir l'interface web.

TOUT D'UN COUP D'ŒIL
• Débit total de téléchargement et d'envoi
• Chaque torrent avec progression, pairs, temps restant, ratio et erreurs
• Filtres : Tous, Actifs, En téléchargement, En partage, En pause
• Démarrez, mettez en pause ou supprimez un torrent (avec ses données si vous le souhaitez) en un clic
• Le badge indique les téléchargements actifs et passe au rouge en cas d'erreur

AJOUTEZ DES TORRENTS EN UN CLIC
• Un clic sur un lien .torrent ou magnet ouvre une fenêtre d'ajout au lieu d'un téléchargement
• Nom, taille, tracker, commentaire et liste complète des fichiers avant l'ajout
• Décochez les fichiers inutiles
• Choisissez le dossier de destination et voyez l'espace libre
• Ajoutez-le démarré ou en pause
• Fonctionne aussi avec les liens qui ne finissent pas par .torrent et sur les sites qui demandent une connexion
• Clic droit sur un lien .torrent → « Ajouter à Transmission… »

DOSSIERS SÛRS
Vous choisissez les dossiers, à l'intérieur du dossier de téléchargement de Transmission, où les torrents peuvent être enregistrés. La fenêtre d'ajout ne propose que ceux-là.

PRIVÉ
Aucun compte, aucune statistique, aucune publicité. L'extension ne communique qu'avec votre propre serveur Transmission et, lorsque vous ajoutez un lien .torrent, avec le site qui héberge ce fichier.

CONFIGURATION
Saisissez l'adresse du serveur (par exemple 192.168.1.10), un identifiant et un mot de passe si besoin, puis « Tester la connexion ». Nécessite un serveur Transmission avec l'accès à distance (RPC) activé.

Transmission Remote est un projet indépendant, sans lien avec le projet Transmission.
```

---

## Português (Brasil) (pt-BR)

**Termos de pesquisa**: `transmission` · `torrent` · `magnet` · `bittorrent` · `remoto` · `nas` · `seedbox`

```
O Transmission Remote coloca seu servidor BitTorrent Transmission na barra de ferramentas do Edge. Veja o que seu servidor doméstico, NAS ou seedbox está fazendo e adicione torrents sem abrir a interface web.

TUDO EM UMA OLHADA
• Velocidade total de download e upload
• Cada torrent com progresso, pares, tempo restante, proporção e erros
• Filtros: Todos, Ativos, Baixando, Semeando, Pausados
• Inicie, pause ou remova um torrent (com os dados, se quiser) com um clique
• O ícone mostra os downloads ativos e fica vermelho em caso de erro

ADICIONE TORRENTS COM UM CLIQUE
• Clicar em um link .torrent ou magnet abre uma janela para adicioná-lo em vez de um download
• Nome, tamanho, tracker, comentário e lista completa de arquivos antes de adicionar
• Desmarque os arquivos que não quiser
• Escolha a pasta de download e veja o espaço livre
• Adicione iniciado ou pausado
• Funciona também com links que não terminam em .torrent e em sites que exigem login
• Clique com o botão direito em um link .torrent → "Adicionar ao Transmission…"

PASTAS SEGURAS
Você decide em quais pastas, dentro da pasta de download do Transmission, os torrents podem ser salvos. A janela de adicionar só oferece essas.

PRIVADO
Sem conta, sem análises, sem anúncios. A extensão se comunica apenas com o seu próprio servidor Transmission e, quando você adiciona um link .torrent, com o site que hospeda esse arquivo.

CONFIGURAÇÃO
Digite o endereço do servidor (por exemplo 192.168.1.10), usuário e senha se houver, e clique em "Testar conexão". Requer um servidor Transmission com acesso remoto (RPC) ativado.

O Transmission Remote é um projeto independente e não é afiliado ao projeto Transmission.
```

---

## Русский (ru)

**Ключевые слова**: `transmission` · `торрент` · `torrent` · `magnet` · `bittorrent` · `nas` · `seedbox`

```
Transmission Remote выводит ваш сервер Transmission на панель инструментов Edge. Следите за тем, что делает домашний сервер, NAS или сидбокс, и добавляйте торренты, не открывая веб-интерфейс.

ВСЁ НА ОДНОМ ЭКРАНЕ
• Общая скорость загрузки и отдачи
• Каждый торрент: прогресс, пиры, оставшееся время, рейтинг и ошибки
• Фильтры: все, активные, загружаются, раздаются, на паузе
• Запуск, пауза или удаление торрента (по желанию вместе с данными) в один клик
• Значок показывает число активных загрузок и краснеет при ошибках

ДОБАВЛЕНИЕ В ОДИН КЛИК
• Клик по .torrent- или magnet-ссылке открывает окно добавления вместо загрузки
• Название, размер, трекер, комментарий и полный список файлов до добавления
• Снимите галочки с ненужных файлов
• Выберите папку загрузки и посмотрите свободное место
• Добавьте с запуском или на паузе
• Работает и со ссылками без .torrent в конце, и на сайтах, где нужен вход в аккаунт
• Правый клик по .torrent-ссылке → «Добавить в Transmission…»

БЕЗОПАСНЫЕ ПАПКИ
Вы сами выбираете, в какие папки внутри папки загрузок Transmission можно сохранять торренты. Окно добавления предлагает только их.

КОНФИДЕНЦИАЛЬНО
Без регистрации, аналитики и рекламы. Расширение общается только с вашим собственным сервером Transmission и, когда вы добавляете ссылку на .torrent, с сайтом, где лежит этот файл.

НАСТРОЙКА
Введите адрес сервера (например, 192.168.1.10), логин и пароль, если они есть, и нажмите «Проверить подключение». Нужен сервер Transmission с включённым удалённым доступом (RPC).

Transmission Remote — независимый проект, не связанный с проектом Transmission.
```

---

## 简体中文 (zh-CN)

**搜索词**: `transmission` · `torrent` · `种子` · `磁力链接` · `bittorrent` · `nas` · `远程`

```
Transmission Remote 把你的 Transmission BitTorrent 服务器放进 Edge 工具栏。随时查看家用服务器、NAS 或 Seedbox 的状态，无需打开网页界面即可添加种子。

一目了然
• 总下载和上传速度
• 每个种子的进度、节点、剩余时间、分享率和错误
• 筛选：全部、活动、下载中、做种中、已暂停
• 一键启动、暂停或删除种子（可同时删除数据）
• 工具栏图标显示活动下载数，出错时变红

一键添加种子
• 在任意网站点击 .torrent 或磁力链接，会打开添加窗口而不是直接下载
• 添加前可查看名称、大小、Tracker、注释和完整文件列表
• 取消勾选不需要的文件
• 选择下载文件夹并查看剩余空间
• 可选择立即开始或暂停添加
• 也支持不以 .torrent 结尾的下载链接以及需要登录的网站
• 右键点击 .torrent 链接 →“添加到 Transmission…”

安全的文件夹
由你决定种子可以保存到 Transmission 下载目录中的哪些文件夹，添加窗口只提供这些文件夹。

注重隐私
无需账号，没有统计，没有广告。扩展只与你自己的 Transmission 服务器通信；添加 .torrent 链接时，还会访问存放该文件的网站。

设置
输入服务器地址（例如 192.168.1.10），如有需要填写用户名和密码，然后点击“测试连接”。需要开启远程访问（RPC）的 Transmission 服务器。

Transmission Remote 是独立项目，与 Transmission 项目无关。
```
