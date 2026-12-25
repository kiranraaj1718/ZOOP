<script>
  import { t } from '../i18n/index.svelte.js';
  import Check from '@lucide/svelte/icons/check';
  import Plus from '@lucide/svelte/icons/plus';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import Dialog from '../components/Dialog.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import PermissionList from '../components/PermissionList.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';

  const data = createResource(async () => {
    const [roles, permissions] = await Promise.all([api.roles(), api.permissions()]);
    return { roles: roles.items, permissions: permissions.items };
  });
  $effect(() => {
    data.reload();
  });

  const AREAS = [
    { value: 'admin', label: 'Office' },
    { value: 'driver', label: 'Driver' },
    { value: 'attendant', label: 'Attendant' },
    { value: 'parent', label: 'Parent' },
    { value: 'student', label: 'Student' },
  ];
  const OWN = { driver: ['own.trips'], attendant: ['own.attendance'], parent: ['own.children'], student: ['own.transport'] };
  /** Drivers and parents can only ever have permissions for their own records. */
  const allowedIn = (portal, { key }) => (portal === 'admin' ? !key.startsWith('own.') : OWN[portal].includes(key));

  const offered = (permissions) =>
    permissions.filter((item) => allowedIn(form.portal, item) && (item.key.startsWith('own.') || session.can(item.key)));

  const mayEdit = (role) => session.can('roles.manage') && role.key !== 'super_admin' && role.key !== session.user.role.key;

  /** Permissions whose grant needs a written reason (kept in the audit). The server checks the same list. */
  const REASON_NEEDED = ['trips.close_exception'];
  let dialog = $state(null);
  let form = $state({});
  let message = $state(null);
  let original = [];
  const addsSensitive = $derived((form.permissions ?? []).some((key) => REASON_NEEDED.includes(key) && !original.includes(key)));
  function open(name, role, extra = {}) {
    const source = role ?? { key: '', name: '', description: '', portal: 'admin', permissions: [], grantable: [] };
    original = [...source.permissions];
    form = { ...source, permissions: [...source.permissions], grantable: [...source.grantable], reason: '', ...extra };
    message = null;
    save.clear();
    remove.clear();
    dialog = name;
  }
  const keyFrom = (name) =>
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^[^a-z]+|_+$/g, '')
      .slice(0, 40);

  const save = createAction(async () => {
    const { key, name, description, portal } = form;
    const fits = (list) =>
      data.data.permissions.filter((item) => list.includes(item.key) && allowedIn(portal, item)).map((item) => item.key);
    const permissions = fits(form.permissions);
    const grantable = fits(form.grantable).filter((permission) => !permissions.includes(permission));
    const body = { name, description, permissions, grantable, ...(form.reason?.trim() && { reason: form.reason.trim() }) };
    if (key) await api.updateRole(key, body);
    else await api.createRole({ ...body, key: keyFrom(name), portal });
    message = t('The role {name} is saved. It applies at once.', { name });
    await data.reload();
  });
  // A permission that this version added to a standard role: reviewed and granted one at a time, with a reason.
  const grant = createAction(async () => {
    await api.updateRole(form.key, { permissions: [...original, form.adding], reason: form.reason.trim() });
    message = t('{role} now has: {permission}. The change is in the audit log.', {
      role: form.name,
      permission: labelOf(form.adding),
    });
    await data.reload();
  });
  const labelOf = (key) => data.data?.permissions.find((item) => item.key === key)?.label ?? key;
  const remove = createAction(async () => {
    await api.deleteRole(form.key);
    message = t('The role {name} is deleted.', { name: form.name });
    await data.reload();
  });
</script>

<PageHeading title={t('Roles')} text="What each role may do. The server checks these rules for every request.">
  {#if session.can('roles.manage')}<Button kind="primary" icon={Plus} onclick={() => open('edit')}>{t('Add role')}</Button>{/if}
</PageHeading>

<Loadable resource={data}>
  {#snippet children({ roles, permissions })}
    <div class="space-y-5">
      {#if message}<Notice tone="good">{message}</Notice>{/if}
      <ul class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {#each roles as role (role.key)}
          <li class="flex flex-col rounded-xl border border-line bg-white p-5">
            <h2 class="font-semibold">{role.name}</h2>
            <p class="mt-1 text-sm text-muted">{role.description}</p>
            <p class="mt-2 text-sm">
              {role.users.toLocaleString('en-IN')}
              {role.users === 1 ? 'user' : 'users'}{role.system ? '' : ', custom role'}
            </p>
            {#if mayEdit(role) && role.newDefaults.length > 0}
              <div class="mt-3 rounded-lg bg-warn-50 p-3 text-sm">
                <p class="font-medium">{t('New in this version, not granted yet:')}</p>
                <ul class="mt-1 space-y-2">
                  {#each role.newDefaults as key (key)}
                    <li class="flex flex-wrap items-center justify-between gap-2">
                      <span>{labelOf(key)}</span>
                      <Button
                        aria-label={t('Review {key} for {role}', { key: labelOf(key), role: role.name })}
                        onclick={() => open('grant', role, { adding: key })}
                      >
                        {t('Review')}
                      </Button>
                    </li>
                  {/each}
                </ul>
              </div>
            {/if}
            {#if mayEdit(role)}
              <div class="mt-4 flex gap-2">
                <Button aria-label={t('Edit {role}', { role: role.name })} onclick={() => open('edit', role)}>{t('Edit')}</Button>
                {#if !role.system}<Button
                    aria-label={t('Delete {role}', { role: role.name })}
                    onclick={() => open('delete', role)}
                  >
                    {t('Delete')}
                  </Button>{/if}
              </div>
            {/if}
          </li>
        {/each}
      </ul>

      <Card title={t('Permissions by role')}>
        <!-- Keyboard users need to reach this box to scroll it. "relative" keeps the hidden words inside it. -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div class="relative overflow-x-auto" tabindex="0" role="region" aria-label={t('Permissions by role')}>
          <table class="w-full min-w-[44rem] text-sm">
            <thead>
              <tr class="border-b border-line text-left">
                <th scope="col" class="py-2 pr-4 font-semibold">{t('Permission')}</th>
                {#each roles as role (role.key)}<th scope="col" class="px-2 py-2 text-center font-semibold">
                    {role.name}
                  </th>{/each}
              </tr>
            </thead>
            <tbody>
              {#each permissions as permission (permission.key)}
                <tr class="border-b border-line last:border-0">
                  <th scope="row" class="py-2.5 pr-4 text-left font-normal">{permission.label}</th>
                  {#each roles as role (role.key)}
                    <td class="px-2 py-2.5 text-center">
                      {#if role.permissions.includes(permission.key)}
                        <Check size={18} class="mx-auto text-good-700" aria-hidden="true" /><span class="sr-only">
                          {t('Yes')}
                        </span>
                      {:else if role.grantable.includes(permission.key)}
                        <span class="text-muted">{t('If granted')}</span>
                      {:else}<span class="sr-only">{t('No')}</span>{/if}
                    </td>
                  {/each}
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </Card>
    </div>

    <Dialog
      title={form.key ? `Edit ${form.name}` : 'Add role'}
      confirmLabel={t('Save role')}
      bind:open={() => dialog === 'edit', (value) => (dialog = value ? 'edit' : null)}
      busy={save.busy}
      error={save.error}
      onconfirm={() => save.run()}
    >
      <Field label={t('Name')} required maxlength="60" bind:value={form.name} error={save.field('name') ?? save.field('key')} />
      <Field label={t('Description')} maxlength="200" bind:value={form.description} />
      {#if !form.key}<Field label={t('Area')} options={AREAS} bind:value={form.portal} />{/if}
      <PermissionList
        label={t('Everyone with this role may')}
        permissions={offered(permissions)}
        bind:selected={form.permissions}
      />
      {#if addsSensitive}
        <Field
          label={t('Why does this role get the safety exception? (at least 10 characters)')}
          required
          minlength="10"
          maxlength="200"
          bind:value={form.reason}
          error={save.field('reason')}
        />
      {/if}
      {#if form.portal === 'admin'}
        <PermissionList
          label={t('Can be granted to single users of this role')}
          permissions={offered(permissions).filter((item) => !form.permissions.includes(item.key))}
          bind:selected={form.grantable}
        />
      {/if}
    </Dialog>
    <Dialog
      title={t('Grant to {role}: {permission}', { role: form.name, permission: labelOf(form.adding) })}
      confirmLabel={t('Grant')}
      bind:open={() => dialog === 'grant', (value) => (dialog = value ? 'grant' : null)}
      busy={grant.busy}
      error={grant.error}
      onconfirm={() => grant.run()}
    >
      <p class="text-sm">
        {t(
          'This version gives standard {form} roles this permission. Existing databases keep their roles as they were until you grant it here. Everyone with the role gets it at once; people assigned to schools use it only for those schools.',
          { form: form.name },
        )}
      </p>
      {#if form.adding === 'trips.close_exception'}
        <p class="text-sm">
          {t(
            "It lets them close a trip when a child has no drop-off, with a reason for each child. The officials are alerted, the attendance stays as recorded and the child's incident stays open until it is resolved.",
          )}
        </p>
      {/if}
      <Field
        label={t('Reason (at least 10 characters, kept in the audit log)')}
        required
        minlength="10"
        maxlength="200"
        bind:value={form.reason}
        error={grant.field('reason')}
      />
    </Dialog>
    <Dialog
      title={t('Delete the role {role}?', { role: form.name })}
      confirmLabel={t('Delete role')}
      kind="danger"
      bind:open={() => dialog === 'delete', (value) => (dialog = value ? 'delete' : null)}
      busy={remove.busy}
      error={remove.error}
      onconfirm={() => remove.run()}
    >
      <p>{t('This cannot be undone. A role that still has users cannot be deleted.')}</p>
    </Dialog>
  {/snippet}
</Loadable>
