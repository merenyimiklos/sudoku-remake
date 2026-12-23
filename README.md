# Sudoku Liget

Magyar nyelvű mobilos Sudoku négy nehézséggel, szobakódos közös táblával, versennyel és napi kihívással. A kliens böngészőben és Capacitor alkalmazásként fut. A Node.js szerver Socket.IO-n kezeli a lépéseket, az SQLite adatbázisban tárolja a szobákat és az eredményeket.

## Kipróbálás

Node.js 22.14 vagy újabb és npm szükséges.

```sh
npm ci
npm run build
npm test
npm run e2e
npm start
```

A böngészős teszt telepített Chrome-ot használ és külön memóriabeli adatbázist indít. A helyi cím http://127.0.0.1:4173/. Windows alatt a helyi hálózati próbához futtasd a `./start-lan.ps1 -Address <a gép saját LAN IPv4 címe>` parancsot PowerShellből. A szerver leállítása Ctrl+C.

Két külön telefonon nyisd meg a szerver címét. A beállításokban adjatok meg eltérő nevet. Az egyik játékos a Közösen vagy Verseny gombbal indít szobát. A másik a Szobakód gombbal csatlakozik. Versenyben a házigazda indítja a közös órát. Egy szobába legfeljebb nyolc játékos léphet be.

A ranglistát mód és nehézség szerint lehet szűrni. Minden hiba 10, minden tipp 30 másodpercet ad az időhöz. A napi játék közepes és UTC éjfélkor vált. A vendégazonosító az adott böngészőhöz vagy alkalmazáshoz kötődik. A szerver nélkül indított egyéni játék nem kerül fel a ranglistára.

## Linux és Docker Compose

Külön projektként telepítsd. A meglévő médiaszerver és okosotthon konténereit nem kell módosítani. Ellenőrizd a gép terhelését, a szabad memóriát és a 4173-as portot.

```sh
free -h
uptime
docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}'
ss -ltn 'sport = :4173'
git clone https://github.com/merenyimiklos/sudoku-remake.git
cd sudoku-remake
docker compose config --quiet
docker compose up -d --build
docker compose ps
curl -I http://127.0.0.1:4173/
```

Alapból csak a szervergépről érhető el. Helyi hálózati játékhoz a projekt saját .env fájljában a LIGET_BIND értéke legyen a szerver tényleges belső IPv4-címe, majd ismét futtasd a `docker compose up -d` parancsot. A telefonon a http://SZERVER-IP:4173/ címet használd. A kliens beállításaiban a játékszerver címe cserélhető.

Az adatbázis a liget-data kötet /data/liget.sqlite fájlja. Mentéshez állítsd le a játékot a `docker compose stop liget` paranccsal, készíts másolatot a `docker compose cp liget:/data/liget.sqlite ./backup.sqlite` paranccsal, majd `docker compose start liget`. A kötet törlése az eredményeket is törli. Egy szerverpéldányt futtass.

## Mobil

```sh
npm run build
npx cap sync
npx cap open android
# macOS és Xcode esetén
npx cap open ios
```

A VITE_SERVER buildváltozóval adható meg a szerver alapértelmezett címe. Kiadáshoz HTTPS és WebSocket támogatás kell. Az Android helyi tesztverzió HTTP-t használhat a megbízható otthoni hálózaton. A PWA offline gyorsítótára HTTPS-en vagy localhoston működik.

## Fiókok és eredmények

A Google és a GitHub egymástól függetlenül engedélyezhető. A játék minden szolgáltatónál a szolgáltató által hitelesített azonosítót tárolja. A játékos neve továbbra is az eszközön beállított becenév. A közös toplistán megjelenhet, ezért ne használj érzékeny adatot.

Az első belépés átemeli az aktuális vendégazonosítóhoz tartozó szerveres eredményeket. A Ranglista oldalon a legutóbbi 20 játék látható. Másik eszközön ugyanazzal a szolgáltatóval és ugyanazzal a fiókkal lépj be. Második szolgáltatót a már bejelentkezett fiókban csatolj. A külön létrehozott fiókok előzményeit a játék nem egyesíti automatikusan. Az offline játékok és a félbehagyott táblák eszközök közti átvitele nem része a szinkronizálásnak.

### Szerver beállítása

1. A Compose melletti .env fájlban a PUBLIC_ORIGIN a pontos publikus HTTPS-cím záró perjel nélkül, a porttal együtt. Az AUTH_FILE értéke /run/liget/oauth.json. A szerveren a private könyvtár a konténerben futó node felhasználó (UID 1000) számára olvasható legyen. Az első indítás előtt hozz létre benne egy üres JSON-objektumot tartalmazó oauth.json fájlt. A könyvtár jogosultsága 700, a fájlé 600 legyen. A beállítások módosítása után futtasd a docker compose up -d --build parancsot.
2. A [Google Auth Platform](https://console.cloud.google.com/auth/clients) felületén hozz létre Web application típusú ügyfelet. Az engedélyezett átirányítási cím a PUBLIC_ORIGIN után /auth/google/callback. A tesztelési fázisban szükség esetén vedd fel a tesztelőket.
3. A [GitHub OAuth Apps](https://github.com/settings/applications/new) oldalon a Homepage URL a PUBLIC_ORIGIN, az Authorization callback URL végére /auth/github/callback kerül. Nem kell hozzá repóhozzáférés.
4. A szerver termináljában futtasd a python3 configure-login.py parancsot szolgáltatónként egyszer. A program rejtetten kéri a titkos értéket, majd újraindítja a játék konténerét. Titkos adatot ne adj meg parancssori argumentumként, a kliensben vagy a repóban.
5. A mobilcsomag készítésekor a VITE_SERVER egyezzen a PUBLIC_ORIGIN értékével. Belépéshez a rendszer böngészője nyílik meg. Ha régi telepítésben helyi címet állítottál be, töröld a szervercímet a beállításokban, és mentsd el az alapértelmezés visszaállításához.

## Kiadás előtt

Valódi szolgáltatói regisztrációval és fizikai eszközökön is ellenőrizd a belépést. A régi szobák takarítása, az áruházi aláírás és a további terheléspróbák még hátravannak. A tesztportot ne továbbítsd közvetlenül az internetre.
