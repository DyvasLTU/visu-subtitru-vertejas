// Interface texts. Each language lists its lines in the order of KEYS.
// Languages that are not here are translated once on first use and then kept.
const KEYS = `file open save saveAll quit translator language autoLang view themeAuto themeLight themeDark help about aboutText createdBy version
drop dropSub choose from detect encoding auto to search all none start stop original translation cues waiting working done error stopped retry notSupported
groupMt groupAi groupLocal modeQ free pro m_nokey_t m_nokey_d m_freekey_t m_freekey_d m_manual_t m_manual_d m_pro_t m_pro_d m_local_t m_local_d
f_key f_region f_folder f_model f_url f_accessId f_secret f_email limit getKey getProgram loadModels check checkOk keepKey use cancel close forget keyNote planNote
manTitle man1 copy copied openSite man2 man3 next part manMissing
needFile needLang badFile savedAs uiLoading uiFail doneAll closed noFound
saveSrc fps pickTitle track picInfo picLang reading readDone needPair opening formats
film filmOpen filmList filmBtn filmHint filmTitle filmReading filmNone filmRead filmPic filmUnknown filmOther filmLang download upCheck upTitle upHave upAsk upYes upLater upNone upFail upGet upInstall upReady upManual upPage upError`.split(/\s+/);

const T = {
en: `File
Open subtitles…
Save this language…
Save all as ZIP…
Quit
Translator
Language
Automatic (by region)
View
Same as system
Light
Dark
Help
About
Translates subtitles of old and new formats into any language and saves them as .srt.
Created by
Version
Drop a subtitle file here
or choose it from your computer
Choose file
Translate from
Detect automatically
Text encoding
Automatic
Translate into
Find a language
Select all
Clear
Translate
Stop
Original
Translation
Subtitles: {n}
Waiting
Translating
Done
Failed
Stopped
Try again
This translator does not support this language
Translation services
Artificial intelligence
On this computer and your own server
How do you want to use {name}?
FREE
PRO
Free, no sign-up
Works right away. The service may pause you after many requests.
Free account
Create a free account, copy its API key and paste it here. The provider sets the usage limit.
Free through the website
No key needed. The program prepares the text, you paste it into the {name} chat and bring the answer back.
Paid account
Enter the API key of your account. The provider charges for usage.
On this computer
Free and private. The translation program must be installed and running on this computer.
API key
Region
Folder ID
Model
Server address
Access ID
Secret key
E-mail (optional, raises the daily limit)
Character limit
Get a key
Get the program
Load models
Check connection
Connection works
Saved – leave empty to keep it
Use
Cancel
Close
Delete saved key
Keys are stored only on this computer.
A monthly chat subscription (such as Plus) does not include the API key. API use is billed separately.
Translate through {name}
Copy the text
Copy
Copied
Open {name}
Paste it into the chat and copy the whole answer
Paste the answer here
Continue
Part {a} of {b}
Lines missing from the answer: {n}. Ask the chat to finish, then paste the full answer.
Open a subtitle file first
Choose at least one language
No subtitles were found in this file
Saved: {name}
Preparing the interface language…
Could not prepare this language. Check the internet connection.
Translation finished
The program has closed. You can close this window.
Nothing found
Save original as .srt…
Frames per second
Choose subtitles
Subtitle track
These subtitles are pictures. Choose the language written in them and the program will read the text on this computer.
Language in the pictures
Reading text from pictures: {a} / {b}
The text has been read. You can correct mistakes in the original column.
Select these files together: {name}
Opening the file…
Supported formats
Film
Load a film…
Subtitles of this film…
Load a film
Load a film of any format to see the subtitles inside it, save them or translate them.
Subtitles in the film
Looking for subtitles in the film…
No subtitles were found inside this film. Text that is always visible in the picture is part of the video and cannot be taken out.
Read and translate
Pictures. Choose the language written in them
The program cannot read this kind of subtitles
Another film
Unknown language
Download {name}
Check for updates…
New version {name}
Your version: {name}
Do you allow the program to update? It will restart, so save your translations first.
Update
Later
You have the newest version.
Could not check for updates. Try again later.
Downloading: {a} / {b} MB
Installing…
Updated. The program is restarting…
The program cannot replace its files in this folder. Download the new version from its page.
Open the download page
The update failed: {name}`,
lt: `Failas
Atidaryti subtitrus…
Įrašyti šią kalbą…
Įrašyti visas į ZIP…
Baigti
Vertėjas
Kalba
Automatiškai (pagal regioną)
Rodymas
Kaip sistemoje
Šviesi
Tamsi
Pagalba
Apie
Išverčia senų ir naujų formatų subtitrus į bet kurią kalbą ir įrašo juos .srt formatu.
Sukūrė
Versija
Įmeskite subtitrų failą čia
arba pasirinkite jį iš kompiuterio
Pasirinkti failą
Versti iš
Atpažinti automatiškai
Teksto koduotė
Automatinė
Versti į
Ieškoti kalbos
Pažymėti visas
Išvalyti
Versti
Stabdyti
Originalas
Vertimas
Subtitrų: {n}
Laukia
Verčiama
Baigta
Nepavyko
Sustabdyta
Bandyti dar kartą
Šis vertėjas nepalaiko šios kalbos
Vertimo paslaugos
Dirbtinis intelektas
Šiame kompiuteryje ir savame serveryje
Kaip norite naudoti „{name}“?
NEMOKAMAI
PRO
Nemokamai, be registracijos
Veikia iš karto. Po daugybės užklausų paslauga gali laikinai sustabdyti.
Nemokama paskyra
Susikurkite nemokamą paskyrą, nukopijuokite jos API raktą ir įklijuokite čia. Naudojimo ribą nustato teikėjas.
Nemokamai per svetainę
Rakto nereikia. Programa paruošia tekstą, jūs įklijuojate jį į „{name}“ pokalbį ir grąžinate atsakymą.
Mokama paskyra
Įveskite savo paskyros API raktą. Už naudojimą mokate teikėjui.
Šiame kompiuteryje
Nemokama ir privatu. Vertimo programa turi būti įdiegta ir paleista šiame kompiuteryje.
API raktas
Regionas
Aplanko ID
Modelis
Serverio adresas
Prieigos ID
Slaptas raktas
El. paštas (nebūtina, padidina dienos ribą)
Simbolių riba
Gauti raktą
Gauti programą
Įkelti modelius
Tikrinti ryšį
Ryšys veikia
Įrašytas – palikite tuščią, jei nekeičiate
Naudoti
Atšaukti
Uždaryti
Ištrinti įrašytą raktą
Raktai saugomi tik šiame kompiuteryje.
Mėnesinė pokalbių prenumerata (pvz., „Plus“) API rakto neapima. Už API mokama atskirai.
Versti per „{name}“
Nukopijuokite tekstą
Kopijuoti
Nukopijuota
Atidaryti „{name}“
Įklijuokite jį į pokalbį ir nukopijuokite visą atsakymą
Įklijuokite atsakymą čia
Tęsti
{a} dalis iš {b}
Atsakyme trūksta eilučių: {n}. Paprašykite pokalbio užbaigti ir įklijuokite visą atsakymą.
Pirmiausia atidarykite subtitrų failą
Pasirinkite bent vieną kalbą
Šiame faile subtitrų nerasta
Įrašyta: {name}
Ruošiama sąsajos kalba…
Nepavyko paruošti šios kalbos. Patikrinkite interneto ryšį.
Vertimas baigtas
Programa uždaryta. Šį langą galite užverti.
Nieko nerasta
Įrašyti originalą kaip .srt…
Kadrų per sekundę
Pasirinkite subtitrus
Subtitrų takelis
Šie subtitrai yra paveikslėliai. Pasirinkite, kokia kalba juose parašyta, ir programa perskaitys tekstą šiame kompiuteryje.
Kalba paveikslėliuose
Skaitomas tekstas iš paveikslėlių: {a} / {b}
Tekstas perskaitytas. Klaidas galite pataisyti originalo stulpelyje.
Pasirinkite šiuos failus kartu: {name}
Atidaromas failas…
Palaikomi formatai
Filmas
Įkelti filmą…
Šio filmo subtitrai…
Įkelti filmą
Įkelkite bet kokio formato filmą: pamatysite, kokie subtitrai jame yra, galėsite juos atsisiųsti arba išversti.
Subtitrai filme
Filme ieškoma subtitrų…
Šiame filme subtitrų nerasta. Jei tekstas visada matomas vaizde, jis yra vaizdo dalis ir jo išimti negalima.
Perskaityti ir versti
Paveikslėliai. Pasirinkite, kokia kalba juose parašyta
Šios rūšies subtitrų programa neskaito
Kitas filmas
Nežinoma kalba
Atsisiųsti {name}
Tikrinti, ar yra naujinimų…
Nauja versija {name}
Jūsų versija: {name}
Ar leidžiate atnaujinti programą? Ji bus paleista iš naujo, todėl pirmiausia įrašykite vertimus.
Atnaujinti
Vėliau
Turite naujausią versiją.
Nepavyko patikrinti naujinimų. Bandykite vėliau.
Atsisiunčiama: {a} / {b} MB
Įdiegiama…
Atnaujinta. Programa paleidžiama iš naujo…
Programa negali pakeisti savo failų šiame aplanke. Atsisiųskite naują versiją iš jos puslapio.
Atidaryti atsisiuntimo puslapį
Atnaujinti nepavyko: {name}`,
de: `Datei
Untertitel öffnen…
Diese Sprache speichern…
Alle als ZIP speichern…
Beenden
Übersetzer
Sprache
Automatisch (nach Region)
Ansicht
Wie im System
Hell
Dunkel
Hilfe
Über
Übersetzt Untertitel alter und neuer Formate in jede Sprache und speichert sie als .srt.
Erstellt von
Version
Untertiteldatei hier ablegen
oder vom Computer auswählen
Datei auswählen
Übersetzen aus
Automatisch erkennen
Textkodierung
Automatisch
Übersetzen in
Sprache suchen
Alle auswählen
Leeren
Übersetzen
Stopp
Original
Übersetzung
Untertitel: {n}
Wartet
Wird übersetzt
Fertig
Fehlgeschlagen
Gestoppt
Erneut versuchen
Dieser Übersetzer unterstützt diese Sprache nicht
Übersetzungsdienste
Künstliche Intelligenz
Auf diesem Computer und eigener Server
Wie möchten Sie {name} nutzen?
KOSTENLOS
PRO
Kostenlos, ohne Anmeldung
Funktioniert sofort. Nach vielen Anfragen kann der Dienst eine Pause erzwingen.
Kostenloses Konto
Erstellen Sie ein kostenloses Konto, kopieren Sie den API-Schlüssel und fügen Sie ihn hier ein. Das Limit legt der Anbieter fest.
Kostenlos über die Website
Kein Schlüssel nötig. Das Programm bereitet den Text vor, Sie fügen ihn in den Chat von {name} ein und bringen die Antwort zurück.
Kostenpflichtiges Konto
Geben Sie den API-Schlüssel Ihres Kontos ein. Der Anbieter berechnet die Nutzung.
Auf diesem Computer
Kostenlos und privat. Das Übersetzungsprogramm muss auf diesem Computer installiert und gestartet sein.
API-Schlüssel
Region
Ordner-ID
Modell
Serveradresse
Zugriffs-ID
Geheimer Schlüssel
E-Mail (optional, erhöht das Tageslimit)
Zeichenlimit
Schlüssel holen
Programm holen
Modelle laden
Verbindung prüfen
Verbindung funktioniert
Gespeichert – leer lassen, um ihn zu behalten
Verwenden
Abbrechen
Schließen
Gespeicherten Schlüssel löschen
Schlüssel werden nur auf diesem Computer gespeichert.
Ein monatliches Chat-Abo (z. B. Plus) enthält keinen API-Schlüssel. Die API wird separat berechnet.
Über {name} übersetzen
Text kopieren
Kopieren
Kopiert
{name} öffnen
In den Chat einfügen und die ganze Antwort kopieren
Antwort hier einfügen
Weiter
Teil {a} von {b}
In der Antwort fehlen Zeilen: {n}. Bitten Sie den Chat, sie zu ergänzen, und fügen Sie die ganze Antwort ein.
Öffnen Sie zuerst eine Untertiteldatei
Wählen Sie mindestens eine Sprache
In dieser Datei wurden keine Untertitel gefunden
Gespeichert: {name}
Oberflächensprache wird vorbereitet…
Diese Sprache konnte nicht vorbereitet werden. Prüfen Sie die Internetverbindung.
Übersetzung abgeschlossen
Das Programm wurde beendet. Sie können dieses Fenster schließen.
Nichts gefunden
Original als .srt speichern…
Bilder pro Sekunde
Untertitel auswählen
Untertitelspur
Diese Untertitel sind Bilder. Wählen Sie die Sprache darin, dann liest das Programm den Text auf diesem Computer.
Sprache in den Bildern
Text wird aus Bildern gelesen: {a} / {b}
Der Text wurde gelesen. Fehler können Sie in der Spalte „Original“ korrigieren.
Wählen Sie diese Dateien zusammen aus: {name}
Datei wird geöffnet…
Unterstützte Formate
Film
Film laden…
Untertitel dieses Films…
Film laden
Laden Sie einen Film in beliebigem Format, um seine Untertitel zu sehen, zu speichern oder zu übersetzen.
Untertitel im Film
Untertitel werden im Film gesucht…
In diesem Film wurden keine Untertitel gefunden. Text, der immer im Bild zu sehen ist, gehört zum Video und kann nicht herausgenommen werden.
Lesen und übersetzen
Bilder. Wählen Sie die Sprache, die darin steht
Diese Art von Untertiteln kann das Programm nicht lesen
Anderer Film
Unbekannte Sprache
{name} herunterladen
Nach Updates suchen…
Neue Version {name}
Ihre Version: {name}
Darf das Programm aktualisiert werden? Es startet neu, speichern Sie daher zuerst Ihre Übersetzungen.
Aktualisieren
Später
Sie haben die neueste Version.
Die Suche nach Updates ist fehlgeschlagen. Versuchen Sie es später erneut.
Wird heruntergeladen: {a} / {b} MB
Wird installiert…
Aktualisiert. Das Programm startet neu…
Das Programm kann seine Dateien in diesem Ordner nicht ersetzen. Laden Sie die neue Version von der Seite herunter.
Download-Seite öffnen
Das Update ist fehlgeschlagen: {name}`,
pl: `Plik
Otwórz napisy…
Zapisz ten język…
Zapisz wszystkie jako ZIP…
Zakończ
Tłumacz
Język
Automatycznie (według regionu)
Widok
Jak w systemie
Jasny
Ciemny
Pomoc
O programie
Tłumaczy napisy w starych i nowych formatach na dowolny język i zapisuje je jako .srt.
Autor:
Wersja
Upuść plik z napisami tutaj
albo wybierz go z komputera
Wybierz plik
Tłumacz z
Wykryj automatycznie
Kodowanie tekstu
Automatyczne
Tłumacz na
Szukaj języka
Zaznacz wszystkie
Wyczyść
Tłumacz
Zatrzymaj
Oryginał
Tłumaczenie
Napisy: {n}
Oczekuje
Tłumaczenie
Gotowe
Błąd
Zatrzymano
Spróbuj ponownie
Ten tłumacz nie obsługuje tego języka
Usługi tłumaczeniowe
Sztuczna inteligencja
Na tym komputerze i własnym serwerze
Jak chcesz używać {name}?
ZA DARMO
PRO
Za darmo, bez rejestracji
Działa od razu. Po wielu zapytaniach usługa może wymusić przerwę.
Darmowe konto
Załóż darmowe konto, skopiuj klucz API i wklej go tutaj. Limit ustala dostawca.
Za darmo przez stronę
Klucz nie jest potrzebny. Program przygotowuje tekst, wklejasz go do czatu {name} i przynosisz odpowiedź.
Płatne konto
Wpisz klucz API swojego konta. Dostawca pobiera opłaty za użycie.
Na tym komputerze
Za darmo i prywatnie. Program tłumaczący musi być zainstalowany i uruchomiony na tym komputerze.
Klucz API
Region
ID folderu
Model
Adres serwera
ID dostępu
Tajny klucz
E-mail (opcjonalnie, zwiększa dzienny limit)
Limit znaków
Pobierz klucz
Pobierz program
Wczytaj modele
Sprawdź połączenie
Połączenie działa
Zapisany – zostaw puste, aby zachować
Użyj
Anuluj
Zamknij
Usuń zapisany klucz
Klucze są przechowywane tylko na tym komputerze.
Miesięczna subskrypcja czatu (np. Plus) nie obejmuje klucza API. API jest płatne osobno.
Tłumacz przez {name}
Skopiuj tekst
Kopiuj
Skopiowano
Otwórz {name}
Wklej go do czatu i skopiuj całą odpowiedź
Wklej odpowiedź tutaj
Dalej
Część {a} z {b}
Brakujące wiersze w odpowiedzi: {n}. Poproś czat o dokończenie i wklej całą odpowiedź.
Najpierw otwórz plik z napisami
Wybierz co najmniej jeden język
W tym pliku nie znaleziono napisów
Zapisano: {name}
Przygotowywanie języka interfejsu…
Nie udało się przygotować tego języka. Sprawdź połączenie z internetem.
Tłumaczenie zakończone
Program został zamknięty. Możesz zamknąć to okno.
Nic nie znaleziono
Zapisz oryginał jako .srt…
Klatki na sekundę
Wybierz napisy
Ścieżka napisów
Te napisy są obrazami. Wybierz ich język, a program odczyta tekst na tym komputerze.
Język na obrazach
Odczytywanie tekstu z obrazów: {a} / {b}
Tekst odczytano. Błędy możesz poprawić w kolumnie oryginału.
Wybierz te pliki razem: {name}
Otwieranie pliku…
Obsługiwane formaty
Film
Wczytaj film…
Napisy z tego filmu…
Wczytaj film
Wczytaj film w dowolnym formacie, aby zobaczyć zawarte w nim napisy, zapisać je lub przetłumaczyć.
Napisy w filmie
Szukanie napisów w filmie…
W tym filmie nie znaleziono napisów. Tekst, który zawsze widać na obrazie, jest częścią wideo i nie można go wyjąć.
Odczytaj i przetłumacz
Obrazki. Wybierz język, w którym są napisane
Program nie odczytuje tego rodzaju napisów
Inny film
Nieznany język
Pobierz {name}
Sprawdź aktualizacje…
Nowa wersja {name}
Twoja wersja: {name}
Czy zezwalasz na aktualizację programu? Uruchomi się ponownie, więc najpierw zapisz tłumaczenia.
Aktualizuj
Później
Masz najnowszą wersję.
Nie udało się sprawdzić aktualizacji. Spróbuj później.
Pobieranie: {a} / {b} MB
Instalowanie…
Zaktualizowano. Program uruchamia się ponownie…
Program nie może zastąpić swoich plików w tym folderze. Pobierz nową wersję z jej strony.
Otwórz stronę pobierania
Aktualizacja nie powiodła się: {name}`,
ru: `Файл
Открыть субтитры…
Сохранить этот язык…
Сохранить все в ZIP…
Выйти
Переводчик
Язык
Автоматически (по региону)
Вид
Как в системе
Светлая
Тёмная
Справка
О программе
Переводит субтитры старых и новых форматов на любой язык и сохраняет их в .srt.
Автор:
Версия
Перетащите файл субтитров сюда
или выберите его на компьютере
Выбрать файл
Перевести с
Определить автоматически
Кодировка текста
Автоматически
Перевести на
Найти язык
Выбрать все
Очистить
Перевести
Остановить
Оригинал
Перевод
Субтитров: {n}
Ожидает
Переводится
Готово
Ошибка
Остановлено
Повторить
Этот переводчик не поддерживает этот язык
Службы перевода
Искусственный интеллект
На этом компьютере и своём сервере
Как вы хотите использовать {name}?
БЕСПЛАТНО
PRO
Бесплатно, без регистрации
Работает сразу. После множества запросов служба может временно ограничить доступ.
Бесплатный аккаунт
Создайте бесплатный аккаунт, скопируйте API-ключ и вставьте его сюда. Лимит устанавливает поставщик.
Бесплатно через сайт
Ключ не нужен. Программа готовит текст, вы вставляете его в чат {name} и возвращаете ответ.
Платный аккаунт
Введите API-ключ своего аккаунта. За использование платите поставщику.
На этом компьютере
Бесплатно и конфиденциально. Программа перевода должна быть установлена и запущена на этом компьютере.
API-ключ
Регион
ID каталога
Модель
Адрес сервера
ID доступа
Секретный ключ
Эл. почта (необязательно, повышает дневной лимит)
Лимит символов
Получить ключ
Получить программу
Загрузить модели
Проверить соединение
Соединение работает
Сохранён – оставьте пустым, чтобы не менять
Использовать
Отмена
Закрыть
Удалить сохранённый ключ
Ключи хранятся только на этом компьютере.
Месячная подписка на чат (например, Plus) не включает API-ключ. API оплачивается отдельно.
Перевод через {name}
Скопируйте текст
Копировать
Скопировано
Открыть {name}
Вставьте его в чат и скопируйте весь ответ
Вставьте ответ сюда
Продолжить
Часть {a} из {b}
В ответе не хватает строк: {n}. Попросите чат закончить и вставьте весь ответ.
Сначала откройте файл субтитров
Выберите хотя бы один язык
В этом файле субтитры не найдены
Сохранено: {name}
Подготовка языка интерфейса…
Не удалось подготовить этот язык. Проверьте подключение к интернету.
Перевод завершён
Программа закрыта. Это окно можно закрыть.
Ничего не найдено
Сохранить оригинал как .srt…
Кадров в секунду
Выберите субтитры
Дорожка субтитров
Эти субтитры — изображения. Выберите их язык, и программа прочитает текст на этом компьютере.
Язык на изображениях
Чтение текста с изображений: {a} / {b}
Текст прочитан. Ошибки можно исправить в столбце оригинала.
Выберите эти файлы вместе: {name}
Открытие файла…
Поддерживаемые форматы
Фильм
Загрузить фильм…
Субтитры этого фильма…
Загрузить фильм
Загрузите фильм любого формата, чтобы увидеть субтитры внутри него, сохранить их или перевести.
Субтитры в фильме
Идёт поиск субтитров в фильме…
В этом фильме субтитры не найдены. Текст, который всегда виден на экране, является частью видео, и извлечь его нельзя.
Прочитать и перевести
Картинки. Выберите, на каком языке они написаны
Программа не читает субтитры этого вида
Другой фильм
Неизвестный язык
Скачать {name}
Проверить обновления…
Новая версия {name}
Ваша версия: {name}
Разрешить обновление программы? Она перезапустится, поэтому сначала сохраните переводы.
Обновить
Позже
У вас самая новая версия.
Не удалось проверить обновления. Попробуйте позже.
Загрузка: {a} / {b} МБ
Установка…
Обновлено. Программа перезапускается…
Программа не может заменить свои файлы в этой папке. Скачайте новую версию с её страницы.
Открыть страницу загрузки
Не удалось обновить: {name}`,
};

const table = {};
for (const [l, s] of Object.entries(T)) {
  const lines = s.split('\n');
  if (lines.length !== KEYS.length) throw new Error(`${l}: ${lines.length} of ${KEYS.length} texts`);
  table[l] = Object.fromEntries(KEYS.map((k, i) => [k, lines[i]]));
}
export { KEYS, table };
