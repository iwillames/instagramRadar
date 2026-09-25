-- Reparo da conta contato@oliviastudio.com.br (auth.users e127d7c9-a43c-4438-a087-aa446d93660a)
-- Situação em 24/09/2026: usuário existe e confirmou o e-mail, mas não tem linha em public.profiles;
-- por isso o trigger on_profile_created_create_workspace nunca rodou e a conta não tem workspace
-- (RLS bloqueia qualquer leitura/gravação no app).
-- Onde rodar: Lovable › Cloud › Database › SQL, ou Supabase › SQL Editor. Tudo-ou-nada, idempotente.

DO $$
DECLARE
  v_user uuid := 'e127d7c9-a43c-4438-a087-aa446d93660a';
  v_ws uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = v_user) THEN
    RAISE EXCEPTION 'usuário não encontrado - nada alterado';
  END IF;

  -- 1) perfil (dispara o trigger que cria workspace + workspace_members + active_workspace_id)
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE user_id = v_user) THEN
    INSERT INTO public.profiles (user_id, person_type, name, phone, cpf, cnpj, razao_social, nome_fantasia, project_name, producer_type, company_type)
    VALUES (v_user, 'pf', 'Olivia Studio', '', '', '', '', '', 'Olivia Studio', 'individual', '');
  END IF;

  -- 2) garantia: se por algum motivo o trigger não criou o vínculo, cria aqui
  SELECT id INTO v_ws FROM public.workspaces WHERE owner_id = v_user LIMIT 1;
  IF v_ws IS NULL THEN
    INSERT INTO public.workspaces (name, owner_id) VALUES ('Meu Ambiente', v_user) RETURNING id INTO v_ws;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.workspace_members WHERE workspace_id = v_ws AND user_id = v_user) THEN
    INSERT INTO public.workspace_members (workspace_id, user_id, role, module_permissions)
    VALUES (v_ws, v_user, 'owner', '{"dashboard":true,"produtos":true,"producao":true,"materia_prima":true,"impressoras":true,"fornecedores":true,"campanhas":true,"clientes":true,"parceiros":true,"comodato":true,"cotacoes":true,"financeiro":true,"relatorios":true,"admin":true}'::jsonb);
  END IF;
  UPDATE public.profiles SET active_workspace_id = v_ws WHERE user_id = v_user AND active_workspace_id IS NULL;

  -- 3) trial alinhado com as outras 10 contas reparadas hoje (14 dias a partir de 24/09)
  UPDATE public.user_subscriptions SET trial_start = now(), trial_end = now() + interval '14 days'
   WHERE user_id = v_user AND status = 'trial';
END $$;

-- Conferência (esperado: membro=1, dono=1, ws_ativo=true)
SELECT (SELECT count(*) FROM public.workspace_members WHERE user_id = 'e127d7c9-a43c-4438-a087-aa446d93660a') AS membro,
       (SELECT count(*) FROM public.workspaces WHERE owner_id = 'e127d7c9-a43c-4438-a087-aa446d93660a') AS dono,
       (SELECT active_workspace_id IS NOT NULL FROM public.profiles WHERE user_id = 'e127d7c9-a43c-4438-a087-aa446d93660a') AS ws_ativo,
       (SELECT trial_end::date FROM public.user_subscriptions WHERE user_id = 'e127d7c9-a43c-4438-a087-aa446d93660a') AS trial_end;
