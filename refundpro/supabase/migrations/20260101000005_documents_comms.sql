-- =====================================================================
-- RefundPro :: 0005 Documents, chat, announcements, tasks, reminders,
-- notifications
-- =====================================================================

-- ---------------------------------------------------------------------
-- Folders & documents (files live in the private "documents" bucket)
-- ---------------------------------------------------------------------
create table public.folders (
  id              uuid primary key default gen_random_uuid(),
  parent_id       uuid references public.folders(id),
  company_id      uuid references public.companies(id),
  name            text not null check (length(trim(name)) > 0 and name !~ '[/\\]'),
  is_system       boolean not null default false,
  is_confidential boolean not null default false,
  restricted      boolean not null default false,   -- only users in document_permissions
  sort            int not null default 0,
  created_by      uuid references public.profiles(id) default auth.uid(),
  created_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  deleted_by      uuid references public.profiles(id)
);
create index folders_parent_idx on public.folders (parent_id);
create index folders_company_idx on public.folders (company_id);
create trigger folders_audit after insert or update or delete on public.folders for each row execute function private.audit_row();

create table public.documents (
  id               uuid primary key default gen_random_uuid(),
  folder_id        uuid references public.folders(id),
  company_id       uuid references public.companies(id),
  name             text not null check (length(trim(name)) > 0),
  description      text,
  mime_type        text not null,
  size_bytes       bigint not null check (size_bytes >= 0),
  storage_path     text not null,
  current_version  int not null default 1,
  is_confidential  boolean not null default false,
  restricted       boolean not null default false,
  client_visible   boolean not null default false,     -- approved for client portal
  expires_on       date,
  expiry_notified_at timestamptz,
  uploaded_by      uuid references public.profiles(id) default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  deleted_by       uuid references public.profiles(id)
);
create index documents_folder_idx on public.documents (folder_id);
create index documents_company_idx on public.documents (company_id);
create index documents_name_trgm on public.documents using gin (name extensions.gin_trgm_ops);
create trigger documents_touch before update on public.documents for each row execute function private.touch_updated_at();
create trigger documents_audit after insert or update or delete on public.documents for each row execute function private.audit_row();

create table public.document_versions (
  id           uuid primary key default gen_random_uuid(),
  document_id  uuid not null references public.documents(id),
  version      int not null,
  storage_path text not null,
  size_bytes   bigint not null,
  mime_type    text not null,
  uploaded_by  uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now(),
  unique (document_id, version)
);
create trigger document_versions_immutable before update or delete on public.document_versions
  for each row execute function private.block_mutation();

create table public.document_permissions (
  id            uuid primary key default gen_random_uuid(),
  folder_id     uuid references public.folders(id) on delete cascade,
  document_id   uuid references public.documents(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  can_view      boolean not null default true,
  can_download  boolean not null default false,
  granted_by    uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now(),
  check ((folder_id is null) <> (document_id is null))
);
create unique index document_permissions_folder_user on public.document_permissions (folder_id, user_id) where folder_id is not null;
create unique index document_permissions_doc_user on public.document_permissions (document_id, user_id) where document_id is not null;
create trigger document_permissions_audit after insert or update or delete on public.document_permissions for each row execute function private.audit_row();

create table public.document_events (
  id           bigserial primary key,
  document_id  uuid not null references public.documents(id),
  event        text not null check (event in ('upload','new_version','download','preview','rename','move','delete',
                                              'restore','share','share_download','edit')),
  actor_id     uuid references public.profiles(id) default auth.uid(),
  details      jsonb,
  ip           text default private.client_ip(),
  created_at   timestamptz not null default now()
);
create index document_events_doc_idx on public.document_events (document_id, created_at desc);
create trigger document_events_immutable before update or delete on public.document_events
  for each row execute function private.block_mutation();

create table public.share_links (
  id           uuid primary key default gen_random_uuid(),
  document_id  uuid not null references public.documents(id),
  token_hash   text not null unique,
  expires_at   timestamptz not null,
  max_uses     int check (max_uses is null or max_uses > 0),
  use_count    int not null default 0,
  created_by   uuid references public.profiles(id) default auth.uid(),
  created_at   timestamptz not null default now(),
  revoked_at   timestamptz,
  check (expires_at <= created_at + interval '30 days')
);
create trigger share_links_audit after insert or update on public.share_links for each row execute function private.audit_row();

alter table public.financial_allocations add constraint financial_allocations_override_doc_fk foreign key (override_document_id) references public.documents(id);
alter table public.facilitators add constraint facilitators_agreement_doc_fk foreign key (agreement_document_id) references public.documents(id);
alter table public.provider_engagements add constraint engagements_invoice_doc_fk foreign key (invoice_document_id) references public.documents(id);
alter table public.transactions add constraint transactions_receipt_doc_fk foreign key (receipt_document_id) references public.documents(id);
alter table public.transactions add constraint transactions_invoice_doc_fk foreign key (invoice_document_id) references public.documents(id);
alter table public.bank_statements add constraint bank_statements_doc_fk foreign key (document_id) references public.documents(id);

-- Walk up the folder tree: confidential / restricted inherit downwards
create or replace function private.folder_chain(p_folder uuid)
returns table (id uuid, is_confidential boolean, restricted boolean)
language sql stable security definer set search_path = '' as $$
  with recursive c as (
    select f.id, f.parent_id, f.is_confidential, f.restricted, 0 as depth from public.folders f where f.id = p_folder
    union all
    select f.id, f.parent_id, f.is_confidential, f.restricted, c.depth + 1 from public.folders f join c on f.id = c.parent_id
    where c.depth < 30)
  select c.id, c.is_confidential, c.restricted from c
$$;

-- Row-level visibility of a folder, from its own columns (usable in RLS
-- including INSERT ... RETURNING) plus its ancestors.
create or replace function private.folder_visible(p_id uuid, p_parent uuid, p_company uuid,
                                                  p_confidential boolean, p_restricted boolean)
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  return public.is_staff() and public.has_perm('view')
    and (p_company is null or public.can_access_company(p_company))
    and (not p_confidential or public.has_perm('view_confidential_finance'))
    and (not p_restricted or (public.has_perm('manage_documents') and public.has_perm('manage_users'))
         or exists (select 1 from public.document_permissions dp where dp.folder_id = p_id and dp.user_id = auth.uid() and dp.can_view))
    and (p_parent is null or public.can_view_folder(p_parent));
end $$;

create or replace function public.can_view_folder(p_folder uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select private.folder_visible(f.id, f.parent_id, f.company_id, f.is_confidential, f.restricted)
                   from public.folders f where f.id = p_folder), false)
$$;

create or replace function private.document_visible(d public.documents, p_download boolean)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_admin boolean;
begin
  if not public.is_active_user() then return false; end if;
  v_admin := public.has_perm('manage_documents') and public.has_perm('manage_users');

  -- Clients: only approved, non-confidential documents of assigned companies
  if not public.is_staff() then
    return d.deleted_at is null and d.client_visible and not d.is_confidential
       and exists (select 1 from public.company_assignments a where a.user_id = auth.uid() and a.company_id = d.company_id
                   and a.can_view_documents and (not p_download or a.can_download))
       and (not p_download or public.has_perm('download'));
  end if;

  if not public.has_perm('view') then return false; end if;
  if d.deleted_at is not null and not public.has_perm('manage_documents') then return false; end if;
  if d.company_id is not null and not public.can_access_company(d.company_id) then return false; end if;
  if d.company_id is not null and not public.is_super_admin() and exists (select 1 from public.company_assignments a
       where a.user_id = auth.uid() and a.company_id = d.company_id and not a.can_view_documents) then return false; end if;
  if d.is_confidential and not public.has_perm('view_confidential_finance') then return false; end if;
  if d.folder_id is not null and not public.can_view_folder(d.folder_id) then return false; end if;
  if d.restricted and not v_admin and not exists (select 1 from public.document_permissions dp
       where dp.document_id = d.id and dp.user_id = auth.uid() and dp.can_view) then return false; end if;
  if p_download then
    if not public.has_perm('download') then return false; end if;
    if d.company_id is not null and not public.is_super_admin() and exists (select 1 from public.company_assignments a
         where a.user_id = auth.uid() and a.company_id = d.company_id and not a.can_download) then return false; end if;
    if d.restricted and not v_admin and not exists (select 1 from public.document_permissions dp
         where dp.document_id = d.id and dp.user_id = auth.uid() and dp.can_download) then return false; end if;
  end if;
  return true;
end $$;

create or replace function public.can_view_document(p_doc uuid, p_download boolean default false)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select private.document_visible(d, p_download) from public.documents d where d.id = p_doc), false)
$$;

-- Default company folder structure
create or replace function private.create_company_folders()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_root uuid;
begin
  insert into public.folders (company_id, name, is_system, created_by)
  values (new.id, new.name || ' (' || new.reference || ')', true, new.created_by) returning id into v_root;
  insert into public.folders (parent_id, company_id, name, is_system, is_confidential, sort, created_by)
  select v_root, new.id, n, true, n like '16.%', ord, new.created_by
  from unnest(array[
    '01. Company Registration Documents','02. Tax Documents','03. Tax Credit Verification','04. Application Letters',
    '05. EC Correspondence','06. RARD Correspondence','07. GD Correspondence','08. Audit Documents',
    '09. External Auditor Documents','10. Audit Reports','11. Payment Approvals','12. Bank Statements',
    '13. Payment Receipts','14. Agreements and Contracts','15. Client Reports','16. Confidential Internal Documents',
    '17. Other Documents']) with ordinality as t(n, ord);
  return null;
end $$;
create trigger companies_create_folders after insert on public.companies
  for each row execute function private.create_company_folders();

-- Resolve a public share token (called by the server with the raw token)
create or replace function public.redeem_share_link(p_token text)
returns table (document_id uuid, storage_path text, name text, mime_type text)
language plpgsql volatile security definer set search_path = '' as $$
declare s public.share_links;
begin
  select * into s from public.share_links
   where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') for update;
  if not found or s.revoked_at is not null or s.expires_at < now()
     or (s.max_uses is not null and s.use_count >= s.max_uses) then
    raise exception 'Link is invalid or has expired';
  end if;
  if exists (select 1 from public.documents d where d.id = s.document_id and d.deleted_at is not null) then
    raise exception 'Link is invalid or has expired';
  end if;
  update public.share_links set use_count = use_count + 1 where id = s.id;
  insert into public.document_events (document_id, event, actor_id, details) values (s.document_id, 'share_download', null, jsonb_build_object('share_link', s.id));
  return query select d.id, d.storage_path, d.name, d.mime_type from public.documents d where d.id = s.document_id;
end $$;
revoke execute on function public.redeem_share_link(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------
create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  kind        text not null default 'info',
  title       text not null,
  body        text,
  link        text,
  read_at     timestamptz,
  send_email  boolean not null default true,
  emailed_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

-- ---------------------------------------------------------------------
-- Chat
-- ---------------------------------------------------------------------
create table public.chat_rooms (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  room_type   text not null check (room_type in ('general','company','direct','department','management','private_group')),
  company_id  uuid references public.companies(id),
  department  text,
  is_private  boolean not null default false,
  description text,
  created_by  uuid references public.profiles(id) default auth.uid(),
  created_at  timestamptz not null default now(),
  archived_at timestamptz,
  check (room_type <> 'company' or company_id is not null)
);
create trigger chat_rooms_audit after insert or update or delete on public.chat_rooms for each row execute function private.audit_row();

create table public.chat_room_members (
  room_id      uuid not null references public.chat_rooms(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  member_role  text not null default 'member' check (member_role in ('member','admin')),
  last_read_at timestamptz,
  joined_at    timestamptz not null default now(),
  primary key (room_id, user_id)
);

create table public.messages (
  id              uuid primary key default gen_random_uuid(),
  room_id         uuid not null references public.chat_rooms(id),
  sender_id       uuid not null references public.profiles(id) default auth.uid(),
  body            text check (body is null or length(body) <= 8000),
  parent_id       uuid references public.messages(id),
  is_pinned       boolean not null default false,
  attachment_path text,
  attachment_name text,
  attachment_type text,
  attachment_size bigint,
  is_voice_note   boolean not null default false,
  mentions        uuid[] not null default '{}',
  edited_at       timestamptz,
  deleted_at      timestamptz,
  created_at      timestamptz not null default now(),
  check (body is not null or attachment_path is not null)
);
create index messages_room_idx on public.messages (room_id, created_at desc);
create index messages_body_trgm on public.messages using gin (body extensions.gin_trgm_ops);

create table public.message_reads (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  read_at    timestamptz not null default now(),
  primary key (message_id, user_id)
);

create or replace function public.can_access_room(p_room uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_staff() and exists (
    select 1 from public.chat_rooms r where r.id = p_room and r.archived_at is null and (
      exists (select 1 from public.chat_room_members m where m.room_id = r.id and m.user_id = auth.uid())
      or public.is_super_admin()
      or (not r.is_private and r.room_type in ('general','department'))
      or (not r.is_private and r.room_type = 'company' and public.can_access_company(r.company_id))))
$$;

create or replace function private.message_notify()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_sender text := (select coalesce(full_name, email) from public.profiles where id = new.sender_id);
        v_room text := (select name from public.chat_rooms where id = new.room_id);
begin
  insert into public.notifications (user_id, kind, title, body, link, send_email)
  select distinct u, 'mention', v_sender || ' mentioned you in ' || v_room, left(coalesce(new.body,'(attachment)'), 200),
         '/chat/' || new.room_id, true
  from unnest(new.mentions) u
  where u <> new.sender_id and exists (select 1 from public.profiles p where p.id = u and p.status = 'active');
  -- direct messages notify the other member(s)
  insert into public.notifications (user_id, kind, title, body, link, send_email)
  select m.user_id, 'message', 'New message from ' || v_sender, left(coalesce(new.body,'(attachment)'), 200), '/chat/' || new.room_id, false
  from public.chat_room_members m join public.chat_rooms r on r.id = m.room_id
  where m.room_id = new.room_id and r.room_type = 'direct' and m.user_id <> new.sender_id
    and not (m.user_id = any(new.mentions));
  return null;
end $$;
create trigger messages_notify after insert on public.messages for each row execute function private.message_notify();

-- Message edits limited to sender (body) or room admins (pin)
create or replace function private.message_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (new.room_id, new.sender_id, new.created_at, new.parent_id) is distinct from (old.room_id, old.sender_id, old.created_at, old.parent_id) then
    raise exception 'Immutable message fields';
  end if;
  if (new.body is distinct from old.body or new.deleted_at is distinct from old.deleted_at) and old.sender_id <> auth.uid()
     and not public.is_super_admin() then
    raise exception 'Only the sender can edit or delete a message' using errcode = '42501';
  end if;
  if new.body is distinct from old.body then new.edited_at := now(); end if;
  return new;
end $$;
create trigger messages_guard before update on public.messages for each row execute function private.message_guard();

-- Seed default rooms
insert into public.chat_rooms (name, room_type, is_private, description, created_by) values
  ('General', 'general', false, 'Whole-team chat', null),
  ('Management', 'management', true, 'Management-only discussions', null),
  ('Finance', 'department', true, 'Finance department channel', null),
  ('Operations', 'department', false, 'Operations department channel', null);

-- ---------------------------------------------------------------------
-- House Updates (announcements)
-- ---------------------------------------------------------------------
create table public.announcements (
  id            uuid primary key default gen_random_uuid(),
  title         text not null,
  body          text not null,
  priority      text not null default 'normal' check (priority in ('normal','important','urgent')),
  is_pinned     boolean not null default false,
  audience_roles text[],                       -- null = all staff
  published_at  timestamptz not null default now(),
  expires_at    timestamptz,
  author_id     uuid references public.profiles(id) default auth.uid(),
  created_at    timestamptz not null default now()
);
create trigger announcements_audit after insert or update or delete on public.announcements for each row execute function private.audit_row();

create table public.announcement_reads (
  announcement_id uuid not null references public.announcements(id) on delete cascade,
  user_id         uuid not null references public.profiles(id) on delete cascade,
  read_at         timestamptz not null default now(),
  primary key (announcement_id, user_id)
);

create or replace function private.announcement_notify()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (user_id, kind, title, body, link, send_email)
  select p.id, 'announcement', 'House Update: ' || new.title, left(new.body, 200), '/house-updates', new.priority <> 'normal'
  from public.profiles p left join public.roles r on r.id = p.role_id
  where p.status = 'active' and p.user_type = 'staff' and p.id <> coalesce(new.author_id, '00000000-0000-0000-0000-000000000000')
    and (new.audience_roles is null or r.key = any(new.audience_roles));
  return null;
end $$;
create trigger announcements_notify after insert on public.announcements for each row execute function private.announcement_notify();

-- ---------------------------------------------------------------------
-- Tasks & reminders
-- ---------------------------------------------------------------------
create table public.tasks (
  id                       uuid primary key default gen_random_uuid(),
  title                    text not null,
  description              text,
  company_id               uuid references public.companies(id),
  application_id           uuid references public.refund_applications(id),
  assigned_to              uuid references public.profiles(id),
  created_by               uuid references public.profiles(id) default auth.uid(),
  priority                 text not null default 'medium' check (priority in ('low','medium','high','urgent')),
  start_date               date,
  due_date                 date,
  reminder_at              timestamptz,
  status                   text not null default 'todo' check (status in ('todo','in_progress','blocked','done','cancelled')),
  recurrence               text not null default 'none' check (recurrence in ('none','daily','weekly','monthly')),
  supporting_document_ids  uuid[] not null default '{}',
  completion_evidence_document_id uuid references public.documents(id),
  source_message_id        uuid references public.messages(id),
  completed_at             timestamptz,
  overdue_notified_at      timestamptz,
  escalated_at             timestamptz,
  reminder_sent_at         timestamptz,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create index tasks_assignee_idx on public.tasks (assigned_to, status);
create trigger tasks_touch before update on public.tasks for each row execute function private.touch_updated_at();
create trigger tasks_audit after insert or update or delete on public.tasks for each row execute function private.audit_row();

create table public.task_comments (
  id         uuid primary key default gen_random_uuid(),
  task_id    uuid not null references public.tasks(id) on delete cascade,
  author_id  uuid not null references public.profiles(id) default auth.uid(),
  body       text not null,
  created_at timestamptz not null default now()
);

create or replace function private.task_events()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'done' and (tg_op = 'INSERT' or old.status <> 'done') then
    new.completed_at := now();
    -- recurring task: schedule the next occurrence
    if new.recurrence <> 'none' and new.due_date is not null then
      insert into public.tasks (title, description, company_id, application_id, assigned_to, created_by, priority,
                                start_date, due_date, recurrence)
      values (new.title, new.description, new.company_id, new.application_id, new.assigned_to, new.created_by, new.priority,
              new.due_date, new.due_date + case new.recurrence when 'daily' then 1 when 'weekly' then 7 else 30 end, new.recurrence);
    end if;
  end if;
  if new.assigned_to is not null and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to)
     and new.assigned_to <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000') then
    insert into public.notifications (user_id, kind, title, body, link)
    values (new.assigned_to, 'task', 'Task assigned: ' || new.title,
            'Priority ' || new.priority || coalesce(' · due ' || to_char(new.due_date, 'DD/MM/YYYY'), ''), '/tasks?task=' || new.id);
  end if;
  return new;
end $$;
create trigger tasks_events before insert or update on public.tasks for each row execute function private.task_events();

create table public.reminders (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  title       text not null,
  note        text,
  remind_at   timestamptz not null,
  recurrence  text not null default 'none' check (recurrence in ('none','daily','weekly','monthly')),
  company_id  uuid references public.companies(id),
  task_id     uuid references public.tasks(id) on delete cascade,
  is_active   boolean not null default true,
  last_sent_at timestamptz,
  created_at  timestamptz not null default now()
);

-- Convert a chat message into a task
create or replace function public.message_to_task(p_message uuid, p_assignee uuid default null, p_due date default null,
                                                  p_priority text default 'medium')
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare m public.messages; r public.chat_rooms; v uuid;
begin
  perform private.require_perm('create');
  select * into m from public.messages where id = p_message;
  if not public.can_access_room(m.room_id) then raise exception 'PERMISSION_DENIED' using errcode = '42501'; end if;
  select * into r from public.chat_rooms where id = m.room_id;
  insert into public.tasks (title, description, company_id, assigned_to, priority, due_date, source_message_id)
  values (left(coalesce(m.body, 'Follow up on attachment'), 120), m.body, r.company_id, coalesce(p_assignee, auth.uid()),
          p_priority, p_due, m.id)
  returning id into v;
  return v;
end $$;
