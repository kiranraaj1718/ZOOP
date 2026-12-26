<script>
  import { t } from '../i18n/index.svelte.js';
  import { router } from 'svelte-spa-router';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import ChildrenEditor from '../components/ChildrenEditor.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import OneTimeLink from '../components/OneTimeLink.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import PermissionList from '../components/PermissionList.svelte';
  import ProfileFields from '../components/ProfileFields.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { assignableRoles, emptyProfile, PROFILE_TYPE, REASON_NEEDED, toChildLinks } from '../utils/accounts.js';

  const choices = createResource(async () => {
    const [roles, permissions] = await Promise.all([api.roles(), api.permissions()]);
    return { roles: assignableRoles(roles.items), permissions: permissions.items };
  });
  $effect(() => {
    choices.reload();
  });

  const empty = () => ({ name: '', email: '', phone: '', role: '', grants: [], profile: emptyProfile(), children: [] });
  let form = $state({ ...empty(), role: new URLSearchParams(router.querystring).get('role') ?? '' });
  let created = $state.raw(null);
  const role = $derived(choices.data?.roles.find((item) => item.key === form.role));
  /** Duties offered here: a safety exception needs an existing account and a reason. */
  const offered = $derived((role?.grantable ?? []).filter((key) => !REASON_NEEDED.includes(key)));
  const type = $derived(role && PROFILE_TYPE[role.portal]);

  const save = createAction(async () => {
    const { name, email, phone, grants, profile, children } = form;
    const details = {
      staff: { employeeCode: profile.employeeCode, jobTitle: profile.jobTitle },
      driver: { licenceNumber: profile.licenceNumber, licenceExpiry: profile.licenceExpiry },
      parent: { children: toChildLinks(children) },
    }[type];
    created = await api.createUser({
      name,
      email,
      phone: phone.trim() || null,
      role: form.role,
      ...(details && { profile: { type, ...details } }),
      grants: grants.filter((permission) => offered.includes(permission)),
    });
  });
</script>

<PageHeading title={t('Add user')} text="The person chooses their own password with a link that you pass on." />

{#if created}
  <div class="space-y-5">
    <OneTimeLink link={created.link} name={created.user.name} />
    <div class="flex flex-wrap gap-3">
      <Button href="#/users/{created.user.id}">{t('Open account')}</Button>
      <Button
        onclick={() => {
          created = null;
          form = empty();
        }}
      >
        {t('Add another user')}
      </Button>
    </div>
  </div>
{:else}
  <Loadable resource={choices}>
    {#snippet children({ roles, permissions })}
      <form
        class="space-y-5"
        onsubmit={(event) => {
          event.preventDefault();
          save.run();
        }}
      >
        <Card title={t('Person')}>
          <div class="grid gap-4 sm:grid-cols-2">
            <Field
              label={t('Role')}
              required
              options={[{ value: '', label: 'Choose a role' }, ...roles.map(({ key, name }) => ({ value: key, label: name }))]}
              bind:value={form.role}
            />
            <Field label={t('Name')} required maxlength="100" bind:value={form.name} error={save.field('name')} />
            <Field label={t('Email')} type="email" required bind:value={form.email} error={save.field('email')} />
            <Field label={t('Phone (optional)')} type="tel" bind:value={form.phone} error={save.field('phone')} />
            <ProfileFields {type} bind:profile={form.profile} action={save} />
          </div>
        </Card>
        {#if type === 'parent'}
          <Card title={t('Children')}><ChildrenEditor bind:children={form.children} /></Card>
        {/if}
        {#if offered.length > 0}
          <Card title={t('Duties')}>
            <PermissionList
              label={t('What may this person do, besides the basics?')}
              permissions={permissions.filter((permission) => offered.includes(permission.key))}
              bind:selected={form.grants}
            />
          </Card>
        {/if}
        {#if role?.grantable.some((key) => REASON_NEEDED.includes(key))}
          <p class="text-sm text-muted">
            {t("Closing trips by exception is given on the account's page after it is created, with a reason.")}
          </p>
        {/if}
        {#if save.error}<Notice tone="bad">{save.error.message}</Notice>{/if}
        <Button type="submit" kind="primary" busy={save.busy} disabled={!role}>{t('Create account')}</Button>
      </form>
    {/snippet}
  </Loadable>
{/if}
