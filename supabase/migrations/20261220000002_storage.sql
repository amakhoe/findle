-- PDFs dos documentos no Supabase Storage, isolados por instituição:
-- cada ficheiro vive em documentos/<org_id>/<ficheiro>.pdf
insert into storage.buckets (id, name, public)
values ('documentos', 'documentos', false)
on conflict (id) do nothing;

create policy "instituicao le os seus ficheiros"
  on storage.objects for select to authenticated
  using (bucket_id = 'documentos'
         and (storage.foldername(name))[1] = (select private.org_id()));

create policy "financeiro carrega ficheiros da sua instituicao"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'documentos'
              and (storage.foldername(name))[1] = (select private.org_id())
              and (select private.can_write_finance()));
