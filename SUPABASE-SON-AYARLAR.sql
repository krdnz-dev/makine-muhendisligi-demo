-- ÜÇGEN MÜHENDİSLİK: admin panelinden başvuru + mesaj silme
-- Supabase Dashboard > SQL Editor bölümünde bir kez çalıştırın.
-- Dosyalar JavaScript tarafında Supabase Storage API ile silinir.

create or replace function public.admin_delete_vehicle_request(p_appointment_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.staff where user_id = auth.uid()
  ) then
    raise exception 'Bu işlem için yönetici yetkisi gereklidir.';
  end if;

  if not exists (select 1 from public.appointments where id = p_appointment_id) then
    raise exception 'Başvuru bulunamadı.';
  end if;

  delete from public.messages where appointment_id = p_appointment_id;
  delete from public.appointments where id = p_appointment_id;
end;
$$;

revoke all on function public.admin_delete_vehicle_request(uuid) from public;
grant execute on function public.admin_delete_vehicle_request(uuid) to authenticated;

-- Storage API üzerinden belge silmeye yalnızca staff tablosundaki personel izinli olsun.
drop policy if exists "Staff can delete application documents" on storage.objects;
create policy "Staff can delete application documents"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'application-documents'
  and exists (
    select 1 from public.staff where user_id = auth.uid()
  )
);

-- İKİNCİ YÖNETİCİ:
-- Önce Supabase Dashboard > Authentication > Users > Add user bölümünden
-- ucgenmuhendislik61@gmail.com adresiyle kullanıcı oluşturun ve e-postayı onaylayın.
-- Ardından aşağıdaki sorguyu çalıştırın. Şifreyi SQL'e veya site dosyalarına yazmayın.
insert into public.staff (user_id, role)
select id, 'admin'
from auth.users
where lower(email) = lower('ucgenmuhendislik61@gmail.com')
on conflict (user_id) do update set role = excluded.role;
