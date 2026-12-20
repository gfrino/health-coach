# AlbA backend (EAS Hosting)

Progetto Expo separato dall'app, con solo **API routes** su EAS Hosting. È separato perché
`web.output: "server"` nella config dell'app cambierebbe il fingerprint e bloccherebbe gli OTA.

Regola: **nessun dato di salute passa da qui**. Le routes non salvano nulla e non scrivono log con token.

| Route | Cosa fa |
|---|---|
| `GET /withings/callback` | Redirect URI registrato su Withings: rimanda `code`/`state` a `healthcoach://withings-auth` |
| `POST /withings/token` `{ code }` | Scambia il codice con i token (usa il `client_secret`) |
| `POST /withings/refresh` `{ refresh_token }` | Rinnova i token (Withings ruota il refresh token) |

## Variabili EAS (ambiente `production`)

- `WITHINGS_CLIENT_ID` (plain text)
- `WITHINGS_CLIENT_SECRET` (**sensitive**: Hosting non supporta il tipo "secret")
- `WITHINGS_REDIRECT_URI` = `https://<dominio>.expo.app/withings/callback` (uguale a quello registrato su Withings)

## Comandi

```sh
cd backend
npm install
npm test                 # test della logica (node:test)
npx expo export --platform web
npx eas-cli@latest deploy --prod --environment production
```

Il primo `eas deploy` chiede di creare il progetto EAS `@ticinoweb/alba-backend` e il sottodominio.
