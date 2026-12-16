# Corriamo – Guida passo passo

Tempo totale: circa 45–60 minuti, una volta sola. Non serve il terminale: si fa tutto dal browser.
Ti servono: un computer (meglio) con un browser, il tuo iPhone, e la tua email.

> Segui i passaggi **nell'ordine**. Dopo ogni parte c'è un “Come capisco che è andata bene”.

---

## PARTE 1 – Mettere l'app online (GitHub Pages)

**Cos'è:** GitHub è un “armadio” gratuito per i file dell'app; GitHub Pages la pubblica con un indirizzo `https://…`.

1. Vai su **github.com** e crea un account gratuito (se non lo hai già). Scegli un nome utente semplice, per esempio `nicole-rossi`.
2. Il repository (la “cartella online”) con tutti i file te lo faccio creare io qui nella chat: tocca il pulsante che comparirà e conferma. Chiamalo `corriamo`.
3. Quando ti dirò che i file sono caricati, vai sulla pagina del repository → **Settings** (Impostazioni) → nel menu a sinistra **Pages**.
4. Sotto “Build and deployment” → “Source”: **Deploy from a branch**. Sotto “Branch” scegli **main** e la cartella **/ (root)** → **Save**.
5. Aspetta 1–2 minuti e ricarica la pagina: in alto comparirà *“Your site is live at https://TUONOME.github.io/corriamo/”*. **Questo è il link dell'app.** Segnatelo.

*Come capisco che è andata bene:* aprendo il link vedi la schermata “Corriamo – Chi sei?”.

---

## PARTE 2 – Creare il “magazzino” dei dati (Supabase)

1. Vai su **supabase.com** → **Start your project** → accedi con GitHub (il modo più semplice).
2. **New project**. Scegli:
   - Name: `corriamo`
   - Database password: premi “Generate a password” e **copiala in un posto sicuro** (non la useremo, ma non perderla).
   - Region: **Central EU (Frankfurt)** o la più vicina all'Italia.
   - Piano: **Free**.
   Premi **Create new project** e aspetta ~2 minuti.
3. Nel menu a sinistra apri **SQL Editor** → **New query**.
4. Apri nel repository il file `supabase/setup.sql`, premi il pulsante **Copy raw file** (due quadratini), incolla tutto nell'editor di Supabase e premi **Run**. Deve comparire “Success. No rows returned”.
5. Ora ti servono due valori. Vai in **Project Settings** (ingranaggio in basso a sinistra) → **API** (oppure “API Keys”):
   - **Project URL** (tipo `https://abcdefgh.supabase.co`)
   - la chiave **anon public** (una stringa lunghissima; nei progetti nuovi si chiama “publishable key” ed inizia con `sb_publishable_`).
   Tienili pronti. Sono valori pubblici per natura, non sono segreti.

---

## PARTE 3 – Le chiavi delle notifiche (VAPID)

Sono due “chiavi” che permettono alla tua app di mandare notifiche (una pubblica e una segreta).

1. Apri nel browser: `https://TUONOME.github.io/corriamo/tools/vapid.html`
2. Premi **Crea le chiavi**. Compaiono due caselle.
3. **Chiave pubblica** → la useremo in due posti (config.js e Supabase).
4. **Chiave privata** → **segreta**: va **solo** nei segreti di Supabase. Mai in config.js, mai su WhatsApp, mai nel repository.
5. Copiale in un blocco note provvisorio. Le chiavi sono generate dal tuo browser: nessuno le ha viste.

---

## PARTE 4 – I segreti e la funzione che invia le notifiche

1. In Supabase → **Edge Functions** (menu a sinistra) → **Secrets** (o “Manage secrets”).
2. Aggiungi questi 4 segreti (nome → valore):
   | Nome | Valore |
   |---|---|
   | `VAPID_PUBLIC_KEY` | la chiave pubblica |
   | `VAPID_PRIVATE_KEY` | la chiave privata |
   | `VAPID_SUBJECT` | `mailto:` seguito dalla tua email, es. `mailto:nome@gmail.com` |
   | `REMINDER_SECRET` | una frase lunga a tua scelta, senza spazi, es. `rosa-limone-tramonto-4821` (**annotala**: serve nella Parte 5) |
3. Sempre in **Edge Functions** → **Deploy a new function** → **Via Editor**.
4. Chiama la funzione esattamente **`push`** (minuscolo).
5. Cancella il codice di esempio, apri nel repository il file `supabase/functions/push/index.ts`, copia tutto (**Copy raw file**), incollalo e premi **Deploy**.
6. Apri la funzione `push` → **Details** / **Settings** e **disattiva “Verify JWT”** (interruttore su OFF), poi salva. *Perché:* la funzione si protegge già da sola (codice di famiglia / segreto), e così funziona con tutti i tipi di chiave Supabase.

---

## PARTE 5 – Il promemoria delle 12:00

1. Apri nel repository `supabase/cron.sql` e copialo.
2. Incollalo in **SQL Editor** → **New query**, e **prima di premere Run** sostituisci:
   - `IL-TUO-PROGETTO` (compare 4 volte) → la parte iniziale del tuo Project URL (es. `abcdefgh`)
   - `IL-TUO-SEGRETO` (4 volte) → il tuo `REMINDER_SECRET`
3. **Run**. Se compare un errore su `pg_cron` o `pg_net`, vai in **Database → Extensions**, attiva **pg_cron** e **pg_net**, e rilancia.

*Come funziona l'orario:* il pianificatore parte sia alle 10:00 sia alle 11:00 (ora UTC). La funzione controlla da sola che in Italia siano le 12 e negli altri casi non fa nulla: ora legale e ora solare sono quindi sempre corrette.

---

## PARTE 6 – Collegare l'app

1. Nel repository apri il file **`config.js`** → icona della **matita** (Edit).
2. Incolla i 3 valori tra le virgolette:
   - `SUPABASE_URL` → Project URL
   - `SUPABASE_ANON_KEY` → chiave anon/publishable
   - `VAPID_PUBLIC_KEY` → chiave **pubblica**
3. **Commit changes** (pulsante verde) → **Commit changes**.
4. Aspetta 1–2 minuti (GitHub ripubblica il sito).

---

## PARTE 7 – Installare l'app sull'iPhone (tu, poi tua mamma)

**Importante: usa Safari** (non Chrome, non il browser di WhatsApp).

1. Su Safari apri il link `https://TUONOME.github.io/corriamo/`.
2. Tocca il pulsante **Condividi** (quadrato con la freccia verso l'alto, in basso al centro).
3. Scorri il menu e tocca **Aggiungi alla schermata Home**.
   - Se non vedi l'opzione: scorri fino in fondo al menu e tocca “Modifica azioni”, oppure controlla di essere in Safari.
   - Se compare “Apri come app web”, lascialo attivo.
4. Tocca **Aggiungi**. Sulla Home comparirà l'icona con i due pallini viola e verde, sotto la scritta **Corriamo**.
5. **Apri l'app dall'icona sulla Home** (non da Safari). Scegli il tuo nome, inserisci il **codice di famiglia** (stesso su entrambi i telefoni) e tocca **Entra**.

**Per tua mamma:** mandale su WhatsApp il link, poi falle fare gli stessi passaggi. Se è con lei al telefono, fai tu i passi 2–5 e lei sceglie “Elisa”. Attenzione: se tocca il link da WhatsApp si apre il browser interno di WhatsApp, che **non** permette di installare. Deve toccare i tre puntini / l'icona “Apri in Safari” e ripartire da lì.

### Attivare le notifiche (su ogni telefono)
1. Apri l'app **dall'icona sulla Home**.
2. Tocca **Attiva le notifiche** (banner in alto, oppure in Progressi → Notifiche).
3. iPhone chiede il permesso: tocca **Consenti**.
4. Vai in **Progressi → Notifiche → Invia una notifica di prova**: dopo qualche secondo deve arrivare “Prova riuscita! 🎉”.
5. Per disattivarle: stesso posto, **Disattiva le notifiche**.

**Se il permesso viene negato per sbaglio:** Impostazioni di iPhone → Notifiche → Corriamo → Consenti notifiche.

### Verifica finale in due
- Tu segni l'uscita → tua mamma deve ricevere “Nicole è uscita oggi! 💜”.
- Tua mamma segna → tu ricevi “Elisa è uscita oggi! 💚”.
- Chi segna non riceve nulla. Annullare non invia nulla. Più tocchi nello stesso giorno = una sola notifica.
- Il promemoria delle 12:00 arriva solo a chi non è ancora uscita.

---

## Limiti e onestà

**Notifiche su iPhone**
- Funzionano **solo** se l'app è installata sulla Home (iOS 16.4 o successivo) e aperta almeno una volta da lì.
- Possono arrivare con qualche minuto di ritardo; il “mezzogiorno” è indicativo, non al secondo.
- Con **Modalità Focus / Non disturbare** o schermo in risparmio energetico, la notifica può non suonare o comparire solo in seguito.
- Se per tanti giorni non si apre l'app, o dopo aggiornamenti iOS / reinstallazioni, iOS può invalidare l'iscrizione: aprite l'app e controllate che sia ancora “attiva” (altrimenti Attiva le notifiche di nuovo). Le iscrizioni scadute vengono rimosse automaticamente dal server.
- Ogni telefono è associato alla persona scelta in alto in quel momento: se cambi nome sullo stesso telefono, le notifiche seguono il nuovo nome.

**Sicurezza del codice di famiglia**
- Non c'è un login: chi conosce il codice vede e modifica le uscite. Sul server il codice non è salvato in chiaro (solo la sua impronta) e le tabelle non sono leggibili dall'esterno, ma **non c'è limite ai tentativi**: un codice facile da indovinare (es. “corriamo”) è debole. Scegliete una frase lunga e non banale (3–4 parole).
- I dati sono solo date, tipo di uscita e minuti: il rischio è basso. Chi avesse il codice potrebbe anche far partire notifiche di prova o false notifiche.

**Piano gratuito Supabase**
- Con l'uso quotidiano di due persone resta ampiamente nei limiti. I progetti gratuiti inattivi per una settimana vengono messi in pausa: usandola ogni giorno non succede (se capitasse, basta “Restore” dal sito Supabase).

**Cosa non ho potuto provare io**
- Ho collaudato l'app (schermata da 390px, chiari/scuri, offline, calendario, grafici, annullamenti) con un Supabase simulato. **Non ho potuto spedire notifiche vere a un iPhone né eseguire la funzione sul tuo Supabase**: per questo la Parte 7 contiene la verifica finale. Se qualcosa non arriva, dimmi a che passaggio e cosa vedi, e lo sistemiamo.

---

## Piccole modifiche in futuro

- **Cambiare un colore:** nel repository apri `style.css` → matita. In cima ci sono `--nicole` e `--elisa` (colori chiari) e, più sotto, le versioni per la modalità scura. Cambia il codice (es. `#6A1B4D`), poi **Commit changes**.
- **Dopo ogni modifica:** apri `sw.js` e cambia `corriamo-v1` in `corriamo-v2` (poi v3…): serve perché i telefoni scarichino la versione nuova. Poi apri l'app due volte.
- **Cambiare i messaggi del promemoria:** `supabase/functions/push/index.ts`, poi ricopia il codice nella funzione `push` su Supabase e premi Deploy.
- **Ripartire con un altro codice:** Progressi → Impostazioni → Cambia codice di famiglia.
