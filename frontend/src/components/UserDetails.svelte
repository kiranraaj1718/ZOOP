<script>
  import ActivityList from './ActivityList.svelte';
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import ChildrenEditor from './ChildrenEditor.svelte';
  import Dialog from './Dialog.svelte';
  import Field from './Field.svelte';
  import Loadable from './Loadable.svelte';
  import Notice from './Notice.svelte';
  import OneTimeLink from './OneTimeLink.svelte';
  import PageHeading from './PageHeading.svelte';
  import Pages from './Pages.svelte';
  import PermissionList from './PermissionList.svelte';
  import ProfileFields from './ProfileFields.svelte';
  import StatusBadge from './StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { assignableRoles, emptyProfile, toChildLinks } from '../utils/accounts.js';
  import { formatDate, formatDateTime } from '../utils/format.js';
  import { USER_STATUS } from '../utils/labels.js';

  let { id } = $props();

  const account = createResource(() => api.user(id));
  const choices = createResource(async () => {
    const [roles, permissions] = await Promise.all([api.roles(), api.permissions()]);
    return { roles: roles.items, permissions: permissions.items };
  });
  let page = $state(1);
  const activity = createResource(() => api.userActivity(id, { page, limit: 10 }));
  const seesActivity = session.can('audit.read');

  $effect(() => {
    account.reload();
    if (session.can('roles.read')) choices.reload();
  });
  $effect(() => {
    void page;
    if (seesActivity) activity.reload();
  });

  let dialog = $state(null); // Name of the open dialog.
  let form = $state({});
  let link = $state.raw(null);
  let message = $state(null);

  const isOwn = $derived(id === session.user.id);
  const manageable = $derived(account.data?.canManage);

  function open(name) {
    const { name: fullName, email, phone, role, grants, profile } = account.data;
    form = {
      ...{ name: fullName, email, phone: phone ?? '', role: role.key, grants: [...grants], reason: '' },
      profile: { ...emptyProfile(), ...profile },
      children: (profile?.children ?? []).map((child) => ({ ...child })),
    };
    for (const action of Object.values(actions)) action.clear();
    message = null;
    dialog = name;
  }

  /** Every change reloads the account and its history, and reports what happened. */
  const change = (work, done) =>
    createAction(async () => {
      await work();
      message = done;
      await Promise.all([account.reload(), seesActivity && activity.reload()]);
    });

  const actions = {
    edit: change(() => {
      const { type } = account.data.profile ?? {};
      const { employeeCode, jobTitle, licenceNumber, licenceExpiry } = form.profile;
      const profile = { staff: { type, employeeCode, jobTitle }, driver: { type, licenceNumber, licenceExpiry } }[type];
      return api.updateUser(id, {
        name: form.name,
        email: form.email,
        phone: form.phone.trim() || null,
        ...(profile && { profile }),
      });
    }, 'The details are saved.'),
    role: change(() => {
      const { grantable } = choices.data.roles.find((role) => role.key === form.role);
      return api.setRole(id, { role: form.role, grants: form.grants.filter((permission) => grantable.includes(permission)) });
    }, 'The role is saved and applies at once.'),
    children: change(() => api.setChildren(id, toChildLinks(form.children)), 'The children are saved.'),
    deactivate: change(() => api.deactivate(id, form.reason), 'The account is inactive and all its sessions have ended.'),
    reactivate: change(() => api.reactivate(id), 'The account can be used again.'),
    sessions: change(() => api.endSessions(id), 'All sessions of this user have ended.'),
    reset: change(async () => {
      ({ link } = await api.resetPassword(id));
    }, null),
  };
  const chosenRole = $derived(choices.data?.roles.find((role) => role.key === form.role));
</script>

{#snippet confirm(name, title, confirmLabel, kind, content)}
  <Dialog
    {title}
    {confirmLabel}
    {kind}
    bind:open={() => dialog === name, (value) => (dialog = value ? name : null)}
    busy={actions[name].busy}
    error={actions[name].error}
    onconfirm={() => actions[name].run()}
  >
    {@render content()}
  </Dialog>
{/snippet}

<Loadable resource={account}>
  {#snippet children(user)}
    <PageHeading title={user.name} text={user.email}><StatusBadge {...USER_STATUS[user.status]} /></PageHeading>

    <div class="space-y-5">
      {#if link}<OneTimeLink {link} name={user.name} />{/if}
      {#if message}<Notice tone="good">{message}</Notice>{/if}
      {#if isOwn}
        <Notice>
          This is your own account. Change your details under <a class="underline" href="#/account">My account</a>. Another
          administrator can change your role.
        </Notice>
      {/if}

      <div class="grid items-start gap-5 lg:grid-cols-2">
        <Card title="Details">
          {#snippet action()}
            <div class="flex flex-wrap gap-3">
              {#if user.profile?.type === 'driver' && session.can('drivers.read')}
                <Button href="#/drivers/{user.profile.id}">Driver record</Button>
              {/if}
              {#if manageable}<Button onclick={() => open('edit')}>Edit details</Button>{/if}
            </div>
          {/snippet}
          <dl class="grid gap-4 text-sm sm:grid-cols-2 [&_dd]:font-medium [&_dt]:text-muted">
            <div>
              <dt>Phone</dt>
              <dd>{user.phone ?? 'Not given'}</dd>
            </div>
            <div>
              <dt>Account created</dt>
              <dd>{formatDate(user.createdAt)}</dd>
            </div>
            <div>
              <dt>Last login</dt>
              <dd>{user.lastLoginAt ? formatDateTime(user.lastLoginAt) : 'Never'}</dd>
            </div>
            <div>
              <dt>Active sessions</dt>
              <dd>{user.activeSessions}</dd>
            </div>
            {#if user.profile?.type === 'driver'}
              <div>
                <dt>Licence number</dt>
                <dd>{user.profile.licenceNumber}</dd>
              </div>
              <div>
                <dt>Licence valid until</dt>
                <dd>{formatDate(user.profile.licenceExpiry)}</dd>
              </div>
            {:else if user.profile?.type === 'staff'}
              <div>
                <dt>Employee code</dt>
                <dd>{user.profile.employeeCode}</dd>
              </div>
              <div>
                <dt>Job title</dt>
                <dd>{user.profile.jobTitle}</dd>
              </div>
            {:else if user.profile?.type === 'student'}
              <div>
                <dt>Student code</dt>
                <dd>{user.profile.studentCode}</dd>
              </div>
              <div>
                <dt>Class</dt>
                <dd>Class {user.profile.class}, section {user.profile.section}</dd>
              </div>
              <div>
                <dt>Admission number</dt>
                <dd>{user.profile.admissionNumber ?? 'Not given'}</dd>
              </div>
              <div>
                <dt>Morning stop</dt>
                <dd>{user.profile.morning?.stop?.name ?? (user.profile.morning?.enabled ? 'Not chosen' : 'Not used')}</dd>
              </div>
              <div>
                <dt>Evening stop</dt>
                <dd>{user.profile.evening?.stop?.name ?? (user.profile.evening?.enabled ? 'Not chosen' : 'Not used')}</dd>
              </div>
            {/if}
          </dl>
        </Card>

        <Card title="Role and permissions">
          {#snippet action()}
            {#if manageable && choices.data}<Button onclick={() => open('role')}>Change role</Button>{/if}
          {/snippet}
          <p class="font-medium">{user.role.name}</p>
          {#if choices.data}
            <ul class="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
              {#each choices.data.permissions.filter( (item) => user.permissions.includes(item.key) ) as permission (permission.key)}
                <li>{permission.label}{user.grants.includes(permission.key) ? ' (granted to this person)' : ''}</li>
              {/each}
            </ul>
          {/if}
        </Card>

        {#if user.profile?.type === 'parent'}
          <Card title="Children">
            {#snippet action()}
              {#if manageable && session.can('students.read')}<Button onclick={() => open('children')}>
                  Change children
                </Button>{/if}
            {/snippet}
            <ul class="divide-y divide-line text-sm">
              {#each user.profile.children as child (child.id)}
                <li class="py-2">
                  <span class="font-medium">{child.name}</span>
                  <span class="block text-muted">Class {child.class}, section {child.section}, {child.studentCode}</span>
                </li>
              {:else}<li class="text-muted">No children linked.</li>{/each}
            </ul>
          </Card>
        {/if}

        {#if manageable}
          <Card title="Access">
            <div class="flex flex-wrap gap-3">
              {#if user.status === 'inactive'}
                <Button kind="primary" onclick={() => open('reactivate')}>Reactivate</Button>
              {:else}
                <Button onclick={() => open('reset')}>
                  {user.status === 'invited' ? 'New activation link' : 'Reset password'}
                </Button>
                {#if user.activeSessions > 0}<Button onclick={() => open('sessions')}>End sessions</Button>{/if}
                <Button kind="danger" onclick={() => open('deactivate')}>Deactivate</Button>
              {/if}
            </div>
          </Card>
        {/if}
      </div>

      {#if seesActivity}
        <Card title="Activity">
          <Loadable resource={activity}>
            {#snippet children({ items, total, limit })}
              <ActivityList {items} who={(item) => item.actor && `By ${item.actor.name}`} />
              <div class="mt-3"><Pages bind:page {total} {limit} /></div>
            {/snippet}
          </Loadable>
        </Card>
      {/if}
    </div>

    {#snippet editForm()}
      <Field label="Name" required maxlength="100" bind:value={form.name} error={actions.edit.field('name')} />
      <Field label="Email" type="email" required bind:value={form.email} error={actions.edit.field('email')} />
      <Field label="Phone (optional)" type="tel" bind:value={form.phone} error={actions.edit.field('phone')} />
      <ProfileFields type={user.profile?.type} bind:profile={form.profile} action={actions.edit} />
    {/snippet}
    {#snippet roleForm()}
      <Field
        label="Role"
        options={assignableRoles(choices.data.roles)
          .filter((role) => role.portal === user.portal)
          .map(({ key, name }) => ({ value: key, label: name }))}
        bind:value={form.role}
      />
      {#if chosenRole?.grantable.length > 0}
        <PermissionList
          label="Extra permissions for this person"
          permissions={choices.data.permissions.filter((permission) => chosenRole.grantable.includes(permission.key))}
          bind:selected={form.grants}
        />
      {/if}
    {/snippet}
    {#snippet childrenForm()}<ChildrenEditor bind:children={form.children} />{/snippet}
    {#snippet deactivateForm()}
      <p>
        {user.name} is logged out everywhere at once and cannot log in. Nothing is deleted, and you can reactivate the account.
      </p>
      <Field label="Reason" required maxlength="200" bind:value={form.reason} error={actions.deactivate.field('reason')} />
    {/snippet}
    {#snippet reactivateText()}<p>{user.name} can log in again with the earlier password.</p>{/snippet}
    {#snippet resetText()}
      <p>You get a link that works once, to pass on to {user.name}. The present password stops working and all sessions end.</p>
    {/snippet}
    {#snippet sessionsText()}<p>{user.name} is logged out on every device, but can log in again.</p>{/snippet}

    {@render confirm('edit', 'Edit details', 'Save', 'primary', editForm)}
    {#if choices.data}{@render confirm('role', 'Change role', 'Save', 'primary', roleForm)}{/if}
    {@render confirm('children', 'Change children', 'Save', 'primary', childrenForm)}
    {@render confirm('deactivate', `Deactivate ${user.name}?`, 'Deactivate', 'danger', deactivateForm)}
    {@render confirm('reactivate', `Reactivate ${user.name}?`, 'Reactivate', 'primary', reactivateText)}
    {@render confirm('reset', `Get a new link for ${user.name}?`, 'Get link', 'primary', resetText)}
    {@render confirm('sessions', `End all sessions of ${user.name}?`, 'End sessions', 'primary', sessionsText)}
  {/snippet}
</Loadable>
