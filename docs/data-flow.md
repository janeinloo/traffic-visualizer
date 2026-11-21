# Data flow

Rakendus kasutab kahte eraldi reaalaja andmevoogu:

1. Transpordiameti DATEX II liiklusandmed
2. Tallinna ühistranspordi trammiandmed

Frontend ei suhtle väliste andmeallikatega otse. Kõik andmed liiguvad läbi Node.js / Express backendi, kus need töödeldakse frontendile sobivaks JSON-kujuks.

## Üldine arhitektuur

```mermaid
flowchart TD
    A[Transpordiamet DATEX II] --> B1[measurementSites XML]
    A --> B2[trafficData XML]

    B1 --> C[Node.js / Express backend]
    B2 --> C

    C --> D[fast-xml-parser]
    D --> E[Andmete normaliseerimine ja ühendamine]
    E --> F[/api/traffic-map]

    F --> G[React Traffic view]
    G --> H1[Leaflet kaart]
    G --> H2[Otsing ja filtrid]
    G --> H3[Detailvaade ja võrdlus]
    G --> H4[Recharts statistika]

    I[Tallinna ühistranspordi andmed] --> J1[Live GPS feed]
    I --> J2[Peatuse väljumised]

    J1 --> K[Node.js / Express backend]
    J2 --> K

    K --> L1[/api/trams]
    K --> L2[/api/tram-departures]

    L1 --> M[React Tram view]
    L2 --> M

    M --> N1[Leaflet live trammi kaart]
    M --> N2[Järgmised väljumised]
    M --> N3[Kõndimisaja loogika]
    N3 --> N4[HAKKA MINEMA teavitus]
```

## Liiklusandmete voog

Transpordiameti DATEX II API-st kasutatakse kahte andmeallikat.

### `measurementSites`

Sisaldab muu hulgas:

- mõõtepunkti ID-d
- mõõtepunkti nime
- koordinaate
- mõõtesuunda
- sõiduradade arvu

### `trafficData`

Sisaldab jooksvaid mõõtmisi:

- mõõtmise aega
- liiklusvoogu
- keskmist kiirust
- mõõtesuunda

DATEX vastused saabuvad XML-kujul.

Backend:

1. teeb DATEX API päringud;
2. lisab päringutele serveris hoitava API võtme;
3. parsib XML-i `fast-xml-parser` abil;
4. normaliseerib mõlema andmeallika andmed;
5. ühendab asukoha- ja mõõteandmed `siteReferenceId` alusel;
6. grupeerib kaks sõidusuunda ühe füüsilise mõõtepunkti alla;
7. tagastab frontendile valmis JSON-andmed.

Peamine frontendi kasutatav endpoint on:

```text
GET /api/traffic-map
```

Liiklusandmeid cache'itakse lühiajaliselt, kuna nende väärtused muutuvad sageli. Mõõtepunktide asukohti cache'itakse kauem, kuna need muutuvad harva.

Frontend filtreerib välja punktid, mille kohta hetkel liiklusmõõtmist ei ole, ning kuvab aktiivsed punktid Leafleti kaardil.

Liiklusvoogu kasutatakse:

- markeri suuruse määramiseks;
- madala, keskmise ja kõrge koormustaseme leidmiseks;
- statistika arvutamiseks;
- mõõtepunktide võrdlemiseks.

## Trammiandmete voog

Trammivaade kasutab kahte Tallinna ühistranspordi andmevoogu.

### Reaalaja GPS-positsioonid

Backend laadib sõidukite reaalaja GPS-andmed ja filtreerib välja trammiliinid 1 ja 3.

Andmetest kasutatakse:

- liini
- koordinaate
- sõiduki ID-d
- sihtkohta

Backend tagastab andmed endpointi kaudu:

```text
GET /api/trams
```

Frontend uuendab trammi asukohti automaatselt iga 10 sekundi järel ning kuvab need Leafleti kaardil.

### Tallinna Ülikooli peatuse väljumised

Backend laadib Tallinna Ülikooli trammipeatuste järgmised väljumised.

Andmetest kasutatakse:

- trammiliini
- sihtkohta
- sõiduplaanijärgset aega
- eeldatavat väljumisaega
- väljumiseni jäänud aega
- võimalikku kõrvalekallet sõiduplaanist

Andmed tagastatakse endpointi kaudu:

```text
GET /api/tram-departures
```

Frontend kuvab järgmised väljumised eraldi paneelis.

## „Hakka minema” loogika

Kasutaja määrab hinnangulise kõndimisaja Tallinna Ülikooli trammipeatusesse, näiteks 5 minutit.

Frontend otsib järgmise väljumise, millele on selle kõndimisajaga realistlikult võimalik jõuda.

Näide:

```text
Tramm väljub 2 min pärast
Kõndimisaeg 5 min
→ sellele trammile enam ei jõua

Tramm väljub 6 min pärast
Kõndimisaeg 5 min
→ HAKKA MINEMA!

Tramm väljub 14 min pärast
Kõndimisaeg 5 min
→ võib veel umbes 9 min oodata
```

Funktsioon ei arvuta trammi GPS-positsiooni põhjal ise täpset saabumisaega. Soovitus põhineb väljumiste andmetel ja kasutaja valitud kõndimisajal.

## API võtme turvalisus

DATEX API võti asub ainult serveri `.env` failis:

```text
DATEX_API_KEY=...
```

`.env` fail on lisatud `.gitignore` faili ning seda ei salvestata GitHubi.

Frontend ei saa DATEX API võtit kunagi otse kasutada. Kõik DATEX päringud teeb Express backend.
