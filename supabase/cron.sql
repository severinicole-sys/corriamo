-- ============================================================
--  CORRIAMO – promemoria delle 12:00 (ora italiana)
--  Da eseguire DOPO aver creato la funzione "push" e i segreti.
--  Prima di incollare, sostituisci:
--     IL-TUO-PROGETTO  → la parte iniziale dell'indirizzo del progetto (es. abcdefghijkl)
--     IL-TUO-SEGRETO   → la frase scelta come REMINDER_SECRET
-- ============================================================
create extension if not exists pg_net  with schema extensions;
create extension if not exists pg_cron;

-- Il server lavora in orario UTC. A mezzogiorno italiano sono le 11:00 UTC d'estate
-- e le 10:00 UTC d'inverno. Lo facciamo partire a entrambi gli orari: la funzione
-- controlla da sola che in Italia sia davvero mezzogiorno e negli altri casi non fa nulla.
-- Così ora legale e ora solare sono gestite automaticamente.
select cron.unschedule(jobname) from cron.job where jobname like 'corriamo-promemoria%';

select cron.schedule('corriamo-promemoria-10', '0 10 * * *', $$
  select net.http_post(
    url     := 'https://IL-TUO-PROGETTO.supabase.co/functions/v1/push',
    headers := '{"Content-Type":"application/json","x-reminder-secret":"IL-TUO-SEGRETO"}'::jsonb,
    body    := '{"action":"reminder"}'::jsonb
  );
$$);
select cron.schedule('corriamo-promemoria-11', '0 11 * * *', $$
  select net.http_post(
    url     := 'https://IL-TUO-PROGETTO.supabase.co/functions/v1/push',
    headers := '{"Content-Type":"application/json","x-reminder-secret":"IL-TUO-SEGRETO"}'::jsonb,
    body    := '{"action":"reminder"}'::jsonb
  );
$$);
