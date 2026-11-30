# Data flow

Rakendus kasutab kahte eraldi andmevoogu:

1. Transpordiameti DATEX II liiklusandmed
2. Tallinna ühistranspordi trammiandmed

Reacti frontend ei pöördu liiklus- ega trammiandmete saamiseks otse väliste API-de poole. Päringud liiguvad läbi Node.js / Express backendi, mis töötleb vastused frontendile sobivaks JSON-iks. Leafleti kaardi taustakiht laaditakse eraldi OpenStreetMapist.

## Üldine arhitektuur

```mermaid
flowchart TD
    A["DATEX II: measurementSites XML"] --> C["Express: DATEX XML parsimine"]
    B["DATEX II: trafficData XML"] --> C
    C --> D["Andmete normaliseerimine"]
    D --> E["Mõõtmiste ja asukohtade ühendamine"]
    E --> F["GET /api/traffic-map"]
    F --> G["React: TrafficPage"]
    G --> H1["Leaflet liikluskaart"]
    G --> H2["Otsing ja koormusfiltrid"]
    G --> H3["Detailvaade ja võrdlus"]
    G --> H4["Recharts statistika"]

    I["TLT: trammi GPS-tekstifeed"] --> J["Express: GPS-andmete töötlemine"]
    J --> K["GET /api/trams"]
    L["TLT: peatuste väljumised"] --> M["Express: väljumiste töötlemine"]
    M --> N["GET /api/tram-departures"]
    K --> O["React: TramsPage"]
    N --> O
    O --> P["Leaflet trammikaart"]
    O --> Q["Väljumiste paneel ja kõndimisaja arvutus"]
    Q --> R["HAKKA MINEMA teavitus"]
```

Diagrammil on mõlemad andmevood eraldi harudena, kuid neid teenindab sama Expressi server (`server/index.js`). Kohalikus arenduskeskkonnas suunab Vite `/api` päringud Expressi serverile.

## Liiklusandmete voog

Transpordiameti DATEX II API-st kasutatakse kahte XML-vormingus andmeallikat.

### `measurementSites`

Sisaldab muu hulgas:

- mõõtekoha ja sõidusuuna identifikaatoreid;
- mõõtepunkti nime;
- laius- ja pikkuskraadi;
- mõõtesuunda;
- sõiduradade arvu.

### `trafficData`

Sisaldab muu hulgas:

- mõõtekoha suunapõhist viidet (`siteReferenceId`);
- mõõtmisaega;
- liiklusvoogu;
- keskmist kiirust;
- mõõteperioodi.

### Töötlemine backendis

Backend teeb järgmised sammud:

1. Küsib mõlemad DATEX II XML-andmevood, lisades päringu päisesse serveris hoitava API võtme.
2. Parsib XML-i `fast-xml-parser` abil JavaScripti objektideks.
3. Normaliseerib mõõtekohtade ja mõõtmiste andmed ühtlasele kujule.
4. Eraldab suunapõhisest identifikaatorist füüsilise mõõtekoha ID ja sõidusuuna.
5. Ühendab mõõteandmed asukohaandmetega **täieliku `siteReferenceId`** järgi, et eri suundade andmeid mitte segi ajada.
6. Koondab sama füüsilise mõõtekoha eri sõidusuunad ühise ID alusel üheks kaardipunktiks.
7. Arvutab olemasolevate andmete põhjal punkti liiklusvoo summa, suundade kiiruste aritmeetilise keskmise ja viimase mõõtmisaja.
8. Tagastab JSON-vastuse endpointist `GET /api/traffic-map`.

Lisaks on backendis endpointid `GET /api/traffic` ja `GET /api/sites`, mis tagastavad eraldi normaliseeritud andmed.

### Vahemälu

- `trafficData` tulemusi hoitakse serveri vahemälus **2 minutit**.
- `measurementSites` tulemusi hoitakse serveri vahemälus **24 tundi**.

Vahemälu vähendab korduvaid väliseid päringuid. Vahemälu aegumine ei tähenda iseenesest, et brauser andmeid automaatselt uuendaks: liiklusvaade laadib andmed lehe avamisel ning järgmine päring võib vajaduse korral vahemälu värskendada.

### Kuvamine frontendis

`TrafficPage.tsx` saab andmed teenuse `fetchTrafficMap()` kaudu. Frontend jätab kaardile ainult punktid, mille vähemalt ühel sõidusuunal on olemas **liiklusvoo või kiiruse mõõteväärtus** (`hasTrafficData`). See tingimus näitab andmete olemasolu, mitte kindlat vanusepiiri. Mõõtmisaja põhjal hinnatakse andmete värskust detailvaates eraldi.

Liiklusvoogu kasutatakse:

- markeri suuruse määramiseks;
- suhteliste madala, keskmise ja kõrge koormustaseme arvutamiseks (ligikaudu 33. ja 66. protsentiili piirid);
- liiklusstatistika arvutamiseks;
- kahe mõõtepunkti võrdlemiseks.

Koormuskategooriad võrdlevad mõõtepunkte selle andmestiku sees; need **ei ole ametlikud ummikuastmed**. Otsing ja koormusfilter määravad nähtavad punktid ning statistikapaneel arvutab näitajad nende filtreeritud punktide põhjal.

## Trammiandmete voog

Trammivaade kasutab kahte Tallinna ühistranspordi andmeallikat. Nende kasutamiseks ei ole vaja eraldi API võtit.

### Reaalaja GPS-positsioonid

Backend küsib TLT GPS-tekstifeedi ja:

1. eraldab andmed tekstiridadest ja komadega eraldatud väljadest;
2. valib trammitüübi ning liinid **1** ja **3** (andmevoos `T1` ja `T3`);
3. teisendab koordinaadid kümnendkraadideks, jagades toorväärtused miljoniga;
4. jätab alles korrektsed koordinaadid ning koostab trammide JSON-vastuse.

Endpoint: `GET /api/trams`.

Frontend kuvab trammide asukohad Leafleti kaardil, näitab liini, sihtkohta ja sõiduki ID-d ning võimaldab filtreerida liini järgi. GPS-andmeid küsitakse lehe avamisel ja seejärel **iga 10 sekundi järel**.

### Tallinna Ülikooli peatuse väljumised

Backend küsib Tallinna Ülikooli kahe peatuse ID (`1232` ja `1233`) väljumiste andmed. Töötlemise käigus:

1. loetakse andmevoo päisest selle hetke aeg sekundites alates südaööst;
2. eristatakse peatuste andmeplokid ning valitakse trammiliinid 1 ja 3;
3. võetakse väljumise eeldatav ja sõiduplaanijärgne kellaaeg;
4. arvutatakse väljumiseni jäänud minutid ja graafikust kõrvalekalle;
5. jäetakse alles järgmise **60 minuti** väljumised;
6. järjestatakse need väljumiseni jäänud aja järgi ning tagastatakse kuni **12** väljumist.

Endpoint: `GET /api/tram-departures`.

Frontend kuvab väljumised eraldi paneelis. Väljumiste andmeid küsitakse lehe avamisel ja seejärel **iga 30 sekundi järel**. Liinifilter mõjutab nii kaardil olevaid tramme kui ka väljumiste nimekirja.

## „HAKKA MINEMA!” loogika

Kasutaja valib hinnangulise kõndimisaja Tallinna Ülikooli peatusesse (3, 5, 7 või 10 minutit).

Frontend otsib esimese ajaliselt järjestatud väljumise, mille puhul:

```text
väljumiseni jäänud minutid >= valitud kõndimisaeg
```

Seejärel arvutatakse:

```text
minutid enne minekut = väljumiseni jäänud minutid - kõndimisaeg
```

Kui tulemuseks on **0 või 1 minut**, kuvatakse teavitus **„HAKKA MINEMA!”**. Kui aega on rohkem, näidatakse, kui kaua võib veel enne peatusesse minekut oodata.

Näide viieminutilise kõndimisaja korral:

```text
Tramm väljub 2 min pärast → enam ei jõua, väljumine jäetakse soovituses vahele
Tramm väljub 6 min pärast → 1 min varu → HAKKA MINEMA!
Tramm väljub 14 min pärast → võib veel umbes 9 min oodata
```

Soovitus põhineb väljumiste API ajainfol ja kasutaja valitud kõndimisajal. **Trammi täpset saabumisaega ei arvutata GPS-positsioonist.**

## API võtme turvalisus

DATEX API võti asub serveri kasutatavas projekti juurkausta `.env` failis:

```dotenv
DATEX_API_KEY=your_api_key_here
```

`.env` on lisatud `.gitignore` faili, et päris API võtit GitHubi ei salvestataks. Avalikult jagatavasse `.env.example` faili sobib ainult näidisväärtus.

Express loeb võtme `process.env.DATEX_API_KEY` kaudu ja lisab selle DATEX päringute `X-DATEX-API-KEY` päisesse. Reacti frontend ei saa API võtit ega saada seda oma päringutega edasi.
