import { wireAccountMenu } from './accountMenu.ts';
import { wireLinks } from './links.ts';
import { changeSettings, currentSettings, featureOn, STAGES, stageTag } from './features.ts';
import { errorMessage, type DocsStore } from './store.ts';
import { mountUsage } from './live/usage.ts';
import { mountBell } from './notices/bell.ts';
import { FEATURES, type FeatureId, type Theme, togglable, withFeature } from '../shared/features.ts';

// Settings at /app/settings (public/app/settings.html): the account, the theme, and the alpha and beta
// features a person can turn on. Changes save at once, to the settings record
// in their private space (see features.ts).

type SettingsOptions = {
  root: HTMLElement;
  store: DocsStore;
  avatarUrl?: string;
  accountLabel: string;
  handle?: string;
  displayName?: string;
  // The account, when Google or GitHub can be linked to it.
  linkDid?: string;
  onSignOut: () => void;
};

// Settings are the page's own HTML (public/app/settings.html), with all its
// text. This fills in the account, which toggles are on, and the feature cards.
export function mountSettings({ root, store, avatarUrl, accountLabel, handle, displayName, linkDid, onSignOut }: SettingsOptions) {
  const settings = currentSettings();
  const on = (id: FeatureId) => settings.features.includes(id);

  // The Bluesky display name, then the handle under it. The DID is not shown.
  root.querySelector('[data-settings-name]')!.textContent = displayName || (handle ? `@${handle}` : 'Bluesky account');
  const handleLine = root.querySelector<HTMLElement>('[data-settings-handle]')!;
  handleLine.textContent = handle ? `@${handle}` : '';
  handleLine.hidden = !handle;
  if (avatarUrl) {
    const avatar = document.createElement('img');
    avatar.className = 'settings-account__avatar';
    avatar.src = avatarUrl;
    avatar.alt = '';
    root.querySelector('[data-settings-avatar]')!.replaceWith(avatar);
    const small = avatar.cloneNode() as HTMLImageElement;
    small.removeAttribute('class');
    root.querySelector('[data-settings-account]')!.replaceChildren(small);
  }
  root.querySelector<HTMLInputElement>(`input[name="theme"][value="${settings.theme}"]`)!.checked = true;

  // Each feature's card goes under its stage, if people can turn it on.
  const cards = document.querySelector<HTMLTemplateElement>('#settings-features')!;
  for (const stage of ['beta', 'alpha'] as const) {
    const section = root.querySelector<HTMLElement>(`[data-settings-stage="${stage}"]`)!;
    const features = togglable(STAGES, stage);
    section.hidden = !features.length;
    for (const { id } of features) {
      const card = cards.content.querySelector<HTMLElement>(`[data-feature-card="${id}"]`)!.cloneNode(true) as HTMLElement;
      card.querySelector<HTMLElement>('[data-stage]')!.innerHTML = stageTag(id);
      card.querySelector('[data-feature]')!.setAttribute('aria-checked', String(on(id)));
      section.querySelector('ul')!.append(card);
    }
  }

  // The hours of editing together that everyone has, and has used.
  const hours = root.querySelector<HTMLElement>('[data-settings-live]')!;
  hours.hidden = !featureOn('liveEditing');
  if (!hours.hidden) void mountUsage(hours, store.oauthSession);

  const status = root.querySelector<HTMLElement>('[data-settings-status]')!;
  // The messages are attributes of the status line in the HTML.
  const say = (key: string, values: Record<string, string> = {}) => {
    status.textContent = (status.dataset[`text${key}`] ?? '').replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? '');
  };
  mountBell(root.querySelector<HTMLElement>('[data-settings-account]')!, store.oauthSession);
  wireAccountMenu(root.querySelector('[data-settings-account]')!, { accountLabel, onSignOut });
  root.querySelector('[data-settings-signout]')!.addEventListener('click', onSignOut);

  const save = async (change: Parameters<typeof changeSettings>[1], done: () => void, undo: () => void) => {
    say('Saving');
    try {
      await changeSettings(store, change);
      done();
    } catch (error) {
      undo();
      say('Error', { error: errorMessage(error) });
    }
  };

  root.querySelectorAll<HTMLInputElement>('input[name="theme"]').forEach((input) => {
    input.addEventListener('change', () => {
      if (!input.checked) return;
      const previous = currentSettings().theme;
      const name = input.closest('label')!.textContent!.trim();
      void save((now) => ({ ...now, theme: input.value as Theme }), () => say('Theme', { name }), () => {
        root.querySelector<HTMLInputElement>(`input[name="theme"][value="${previous}"]`)!.checked = true;
      });
    });
  });

  root.querySelectorAll<HTMLButtonElement>('button[data-feature]').forEach((button) => {
    button.addEventListener('click', () => {
      const id = button.dataset.feature as FeatureId;
      const name = FEATURES.find((f) => f.id === id)!.name;
      const turnOn = button.getAttribute('aria-checked') !== 'true';
      button.setAttribute('aria-checked', String(turnOn));
      void save((now) => withFeature(now, id, turnOn), () => { say(turnOn ? 'On' : 'Off', { name }); showKits(); showDomains(); showPublications(); }, () => {
        button.setAttribute('aria-checked', String(!turnOn));
      });
    });
  });

  // Brand kits are for forms, so they're here when AT Forms is on.
  const kits = root.querySelector<HTMLElement>('[data-settings-kits]')!;
  let kitsShown = false;
  const showKits = () => {
    if (kitsShown || !featureOn('forms')) { kits.hidden = !featureOn('forms'); return; }
    kitsShown = true;
    // Shown once its buttons work.
    void import('./forms/kitList.ts').then(({ mountKitList }) => { void mountKitList(kits, store); kits.hidden = !featureOn('forms'); });
  };
  showKits();

  // Custom domains, while that feature is on.
  const domains = root.querySelector<HTMLElement>('[data-settings-domains]')!;
  let domainsShown = false;
  const showDomains = () => {
    domains.hidden = !featureOn('customDomains');
    if (domains.hidden || domainsShown) return;
    domainsShown = true;
    void import('./domains/settings.ts').then(({ mountDomainList }) => mountDomainList(domains, store.oauthSession));
  };
  showDomains();

  // Publications, while publishing is on.
  const publications = root.querySelector<HTMLElement>('[data-settings-publications]')!;
  let publicationsShown = false;
  const showPublications = () => {
    publications.hidden = !featureOn('publishing');
    if (publications.hidden || publicationsShown) return;
    publicationsShown = true;
    void import('./publishing/list.ts').then(({ mountPublications }) => mountPublications(publications, store));
  };
  showPublications();

  void wireLinks(root, linkDid);

  // Arriving from a switched-off feature's page, or a Share dialog: point there.
  const target = window.location.hash ? root.querySelector<HTMLElement>(window.location.hash.replace(/[^#\w-]/g, '')) : null;
  if (target) {
    target.classList.add('is-target');
    target.scrollIntoView({ block: 'center' });
    target.querySelector<HTMLElement>('[data-feature]')?.focus();
  }
}

// The page for a feature that's switched off: where to turn it on. Files made
// with it are untouched. Its text is a <template id="feature-off"> in the HTML
// of the feature's own pages (sheets.html, sheet.html, forms.html, form.html).
// A page that needs two features names the second in the id (feature-off-sheets).
export function mountFeatureOff(root: HTMLElement, id: FeatureId) {
  const template = document.querySelector<HTMLTemplateElement>(`#feature-off-${id}`) ?? document.querySelector<HTMLTemplateElement>('#feature-off')!;
  root.replaceChildren(template.content.cloneNode(true));
  const stage = STAGES[id];
  const variant = stage === 'alpha' || stage === 'beta' ? stage : 'off';
  root.querySelectorAll<HTMLElement>('[data-off-variant]').forEach((part) => { part.hidden = part.dataset.offVariant !== variant; });
  root.querySelectorAll<HTMLElement>('[data-off-settings]').forEach((part) => { part.hidden = variant === 'off'; });
  root.querySelector('[data-stage]')!.innerHTML = stageTag(id);
  document.title = template.dataset.title ?? document.title;
}
