# Traffic Visualizer

Traffic Visualizer on Reacti-põhine veebirakendus, mis visualiseerib reaalaja liiklus- ja ühistranspordiandmeid.

Rakendus koosneb kahest põhivaatest:

- **Liiklusvaade** – Eesti liiklusmõõtepunktide DATEX II andmed
- **Trammivaade** – Tallinna trammiliinide 1 ja 3 reaalaja asukohad ning Tallinna Ülikooli peatuse järgmised väljumised

Rakenduse avalehelt saab valida, kumba vaadet kasutada.

## Dokumentatsioon

Rakenduse arhitektuuri ja andmevoogude põhjalikum kirjeldus:

[Data flow – andmete liikumine ja töötlemine](docs/data-flow.md)

## Funktsionaalsus

### Liiklusvaade

- aktiivsete liiklusmõõtepunktide kuvamine Eesti kaardil
- liikluskoormuse visualiseerimine markeri värvi ja suurusega
- mõõtepunktide otsing
- filtreerimine liikluskoormuse järgi
- mõõtepunkti detailvaade
- liiklusvoo kuvamine sõidusuundade kaupa
- keskmise kiiruse kuvamine
- mõõtmisaja ja andmete värskuse kuvamine
- kahe mõõtepunkti võrdlemine
- võrdlusgraafik
- liiklusandmete statistikavaade
- TOP 5 suurima liiklusvooga mõõtepunkti graafik
- DATEX liiklusandmete avaldamisaja kuvamine

### Trammivaade

- Tallinna trammiliinide 1 ja 3 reaalaja GPS-positsioonide kuvamine
- trammide filtreerimine liini järgi
- trammi liini, sihtkoha ja sõiduki info kuvamine
- automaatne trammi asukohtade uuendamine
- Tallinna Ülikooli trammipeatuste kuvamine kaardil
- järgmiste väljumiste kuvamine
- eeldatava väljumisaja ja väljumiseni jäänud minutite kuvamine
- graafikust kõrvalekalde kuvamine
- kasutaja määratav kõndimisaeg peatusesse
- järgmise realistlikult saavutatava trammi leidmine
- „HAKKA MINEMA!” teavitus, kui on sobiv aeg peatusesse liikuda

## Tehnoloogiad

### Frontend

- React
- TypeScript
- Vite
- React Router
- Tailwind CSS
- Leaflet
- React-Leaflet
- Recharts

### Backend

- Node.js
- Express
- dotenv
- fast-xml-parser

## Andmeallikad

### Transpordiameti DATEX II API

Liiklusvaade kasutab kahte DATEX II andmeallikat:

- `measurementSites` – mõõtepunktide asukohad ja metaandmed
- `trafficData` – värsked liiklusvoo ja keskmise kiiruse mõõtmised

DATEX API võtit kasutatakse ainult backendis ning seda ei saadeta frontendile.

### Tallinna ühistranspordi andmed

Trammivaade kasutab Tallinna ühistranspordi reaalaja andmeid:

- trammide GPS-positsioonid
- Tallinna Ülikooli peatuse järgmised väljumised

Trammiandmete kasutamiseks eraldi API võtit vaja ei ole.

## Projekti ülesehitus

```text
traffic-visualizer/
├── server/
│   └── index.js
├── src/
│   ├── components/
│   │   ├── TrafficComparison.tsx
│   │   ├── TrafficDetails.tsx
│   │   └── TrafficStats.tsx
│   ├── pages/
│   │   ├── HomePage.tsx
│   │   ├── TrafficPage.tsx
│   │   └── TramsPage.tsx
│   ├── services/
│   │   ├── trafficApi.ts
│   │   └── tramApi.ts
│   ├── types/
│   │   └── traffic.ts
│   ├── utils/
│   │   └── traffic.ts
│   ├── App.tsx
│   └── main.tsx
├── .env.example
├── package.json
└── vite.config.ts
```

## Rakenduse vaated

```text
/
├── /traffic
└── /trams
```

- `/` – avaleht ja vaate valik
- `/traffic` – liiklusandmete visualiseerimine
- `/trams` – Tallinna trammide reaalajavaade

## Paigaldamine

### 1. Repositooriumi kloonimine

```bash
git clone https://github.com/janeinloo/traffic-visualizer
cd traffic-visualizer
```

### 2. Dependency'de paigaldamine

```bash
npm install
```

### 3. Keskkonnamuutuja seadistamine

Loo projekti juurkausta `.env` fail.

Näide:

```env
DATEX_API_KEY=your_api_key_here
```

DATEX API võtit ei tohi lisada GitHubi. Projekti `.gitignore` välistab `.env` faili versioonihaldusest.

Näidisväärtus on failis:

```text
.env.example
```

Ilma DATEX API võtmeta saab trammivaadet kasutada, kuid liiklusvaade ei saa Transpordiameti andmeid laadida.

### 4. Backendi käivitamine

Käivita Node/Express server:

```bash
npm run server
```

Backend töötab vaikimisi aadressil:

```text
http://localhost:3001
```

### 5. Frontendi käivitamine

Ava teine terminal ning käivita:

```bash
npm run dev
```

Vite kuvab lokaalse aadressi, tavaliselt:

```text
http://localhost:5173
```

Frontend suunab `/api` päringud Vite proxy kaudu lokaalsele Express backendile.

## Liiklusandmete töötlemine

Backend küsib andmeid kahest DATEX II teenusest:

```text
measurementSites
trafficData
```

`measurementSites` sisaldab mõõtepunktide asukohti ning `trafficData` sisaldab jooksvaid liiklusmõõtmisi.

Backend:

1. laadib DATEX XML-andmed;
2. parsib XML-i `fast-xml-parser` abil;
3. normaliseerib mõõtepunktide ja mõõtmiste andmed;
4. ühendab liiklusmõõtmised ja asukohaandmed sõidusuunapõhiste ID-de järgi ning koondab sama füüsilise mõõtekoha eri suunad üheks kaardipunktiks;
5. tagastab frontendile valmis JSON-andmed `/api/traffic-map` endpointi kaudu.

Liiklusandmeid cache'itakse lühiajaliselt, et vältida ebavajalikke aeglaseid DATEX päringuid. Mõõtepunktide asukohti cache'itakse pikemalt, kuna need muutuvad harva.

Kaardil kuvatakse ainult need mõõtepunktid, mille vähemalt ühe sõidusuuna kohta on olemas liiklusvoo või kiiruse mõõteandmed. Mõõtmisaja põhjal hinnatakse eraldi andmete värskust, mida näidatakse mõõtepunkti detailvaates.

## Trammiandmete töötlemine

Backend laadib Tallinna ühistranspordi reaalaja GPS-andmed ning filtreerib välja trammiliinid 1 ja 3.

Trammide koordinaadid teisendatakse frontendile sobivasse formaati ning edastatakse `/api/trams` endpointi kaudu.

Trammivaade uuendab GPS-positsioone automaatselt iga 10 sekundi järel.

Tallinna Ülikooli peatuse järgmised väljumised laaditakse eraldi ning frontendile edastatakse:

- trammiliin
- sihtkoht
- eeldatav väljumisaeg
- sõiduplaanijärgne väljumisaeg
- väljumiseni jäänud aeg
- võimalik kõrvalekalle sõiduplaanist

Rakendus kasutab väljumiste andmeid ka „HAKKA MINEMA!” soovituse arvutamiseks. Kasutaja määrab peatusesse kõndimiseks vajaliku aja ning rakendus leiab järgmise väljumise, milleni jäänud aeg on vähemalt sama pikk kui valitud kõndimisaeg. Soovitus põhineb väljumiste API andmetel, mitte trammi GPS-positsioonist arvutatud saabumisajal.

## API endpointid

### `GET /api/traffic-map`

Rakenduse peamine liiklusandmete endpoint. Tagastab mõõtepunktide asukohad koos olemasolevate liiklusmõõtmistega.

### `GET /api/traffic`

Tagastab normaliseeritud DATEX liiklusmõõtmised.

### `GET /api/sites`

Tagastab normaliseeritud DATEX mõõtepunktide andmed.

### `GET /api/trams`

Tagastab trammiliinide 1 ja 3 reaalaja GPS-positsioonid.

### `GET /api/tram-departures`

Tagastab Tallinna Ülikooli peatuse järgmised trammiliinide 1 ja 3 väljumised.

## Build ja koodi kontroll

Production build:

```bash
npm run build
```

ESLint kontroll:

```bash
npm run lint
```

## Märkused

DATEX ja Tallinna trammiandmed on reaalajas muutuvad andmeallikad. Seetõttu võivad aktiivsete liiklusmõõtepunktide, trammide ja järgmiste väljumiste arvud eri ajahetkedel muutuda.

Trammi „HAKKA MINEMA!” funktsioon ei arvuta ise trammi täpset GPS-põhist saabumisaega. Soovitus põhineb järgmiste väljumiste infol ja kasutaja määratud kõndimisajal.
