# Loghi ufficiali delle integrazioni

L'app mostra i loghi solo per indicare con quali servizi funziona, senza modificarli.
Ogni marchio ha linee guida proprie: scarica il file dal kit ufficiale, accettandone i termini,
salvalo qui come `<id>.png` (quadrato, sfondo incluso, almeno 120×120 px) e registralo in
`src/integrations/logoAssets.ts`.

| id | Marchio | Fonte ufficiale |
| --- | --- | --- |
| apple_health | Apple Health | ✅ incluso — Wikimedia Commons "Icon - Apple Health.png" |
| health_connect | Health Connect | developer.android.com → Health Connect → brand guidelines |
| openai / chatgpt_account | OpenAI / ChatGPT | openai.com/brand |
| withings | Withings | SVG in `src/integrations/logoAssets.ts` (wordmark da withings.com, 12.2026) |
| oura | Oura | ouraring.com press / brand |
| whoop | Whoop | whoop.com press kit |
| polar | Polar | polar.com media / brand |
| dexcom | Dexcom | Dexcom developer / brand guidelines |
| freestyle_libre | FreeStyle Libre (Abbott) | Abbott media resources |
| accu_chek_smartguide | Accu-Chek (Roche) | Roche media |
| eversense | Eversense (Senseonics) | Senseonics press |
| sibionics | Sibionics | sibionics.com |
| lumen | Lumen | lumen.me press |
| im8 (Health Partners) | IM8 | ✅ incluso come SVG in `src/partners/Im8Logo.tsx` — im8health.com "IM8_Logo-R_Pink.svg" |

Già inclusi automaticamente (non servono file):
- **Apple Intelligence**: simbolo di sistema `apple.intelligence` (SF Symbols, fornito da Apple per le app).
- **Google Gemini, Claude (Anthropic), Fitbit, Garmin, Strava, Kimi**: glifi ufficiali da Simple Icons (CC0), generati con `npm run icons`.
