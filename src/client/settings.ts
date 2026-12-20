import { APP_NAME } from './config.ts';
import { APP_PATH, SETTINGS_PATH } from './routes.ts';
import { wireAccountMenu } from './accountMenu.ts';
import { currentSettings, saveSettings, STAGES, stageTag } from './features.ts';
import { draftEscapeHtml as esc } from './html.ts';
import { errorMessage, type DocsStore } from './store.ts';
import { FEATURES, type Feature, type FeatureId, type Theme, togglable, withFeature } from '../shared/features.ts';

// Settings at /app/settings: the account, the theme, and the alpha and beta
// features a person can turn on. Changes save at once, to the settings record
// in their private space (see features.ts).

export const FEEDBACK_URL = 'https://userinput.app/s/did:plc:l37td5yhxl2irrzrgvei4qay/3n4y272z4ya2h';

type SettingsOptions = {
  root: HTMLElement;
  store: DocsStore;
  avatarUrl?: string;
  accountLabel: string;
  handle?: string;
  onSignOut: () => void;
};

const THEMES: Array<{ value: Theme; label: string; icon: string }> = [
  { value: 'system', label: 'System', icon: 'fa-solid fa-circle-half-stroke' },
  { value: 'light', label: 'Light', icon: 'fa-solid fa-sun' },
  { value: 'dark', label: 'Dark', icon: 'fa-solid fa-moon' },
];

const featureCard = (feature: Feature, on: boolean) => `
  <li class="settings-feature" id="feature-${feature.id}">
    <i class="${feature.icon} settings-feature__icon" aria-hidden="true"></i>
    <div class="settings-feature__text">
      <h3 id="feature-${feature.id}-name">${esc(feature.name)} ${stageTag(feature.id)}</h3>
      <p id="feature-${feature.id}-desc">${esc(feature.description)}</p>
      <a class="settings-feature__feedback" href="${FEEDBACK_URL}" target="_blank" rel="noopener"><i class="fa-regular fa-comment-dots" aria-hidden="true"></i> Send feedback</a>
    </div>
    <button type="button" class="switch" role="switch" aria-checked="${on}" data-feature="${feature.id}" aria-labelledby="feature-${feature.id}-name" aria-describedby="feature-${feature.id}-desc"><span class="switch__thumb"></span></button>
  </li>`;

export function mountSettings({ root, store, avatarUrl, accountLabel, handle, onSignOut }: SettingsOptions) {
  document.title = `Settings – ${APP_NAME}`;
  const settings = currentSettings();
  const beta = togglable(STAGES, 'beta');
  const alpha = togglable(STAGES, 'alpha');
  const on = (id: FeatureId) => settings.features.includes(id);

  root.innerHTML = `
    <div class="home settings-page">
      <header class="home__bar">
        <a class="home__brand" href="${APP_PATH}"><i class="fa-solid fa-hard-drive" aria-hidden="true"></i> <span>AT Drive</span></a>
        <span class="settings-page__spacer"></span>
        <button type="button" class="home__account" data-settings-account aria-label="Account">${avatarUrl ? `<img src="${esc(avatarUrl)}" alt="">` : '<i class="fa-solid fa-circle-user" aria-hidden="true"></i>'}</button>
      </header>
      <main class="settings">
        <a class="settings__back" href="${APP_PATH}"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i> Back to your files</a>
        <h1>Settings</h1>
        <p class="settings__status" data-settings-status role="status" aria-live="polite"></p>

        <section class="settings__section" aria-labelledby="settings-account">
          <h2 id="settings-account">Account</h2>
          <div class="settings-account">
            ${avatarUrl ? `<img class="settings-account__avatar" src="${esc(avatarUrl)}" alt="">` : '<i class="fa-solid fa-circle-user settings-account__avatar settings-account__avatar--none" aria-hidden="true"></i>'}
            <div class="settings-account__who">
              <strong>${esc(handle ? `@${handle}` : accountLabel)}</strong>
              <small>${esc(store.did)}</small>
            </div>
            <button type="button" class="button" data-settings-signout><i class="fa-solid fa-right-from-bracket" aria-hidden="true"></i> Log out</button>
          </div>
        </section>

        <section class="settings__section" aria-labelledby="settings-appearance">
          <h2 id="settings-appearance">Appearance</h2>
          <div class="settings-theme" role="radiogroup" aria-labelledby="settings-appearance">
            ${THEMES.map((theme) => `
              <label class="settings-theme__option">
                <input type="radio" name="theme" value="${theme.value}"${settings.theme === theme.value ? ' checked' : ''}>
                <span><i class="${theme.icon}" aria-hidden="true"></i> ${theme.label}</span>
              </label>`).join('')}
          </div>
          <p class="settings__hint">System follows your device's light or dark setting.</p>
        </section>

        <section class="settings__section" aria-labelledby="settings-beta"${beta.length ? '' : ' hidden'}>
          <h2 id="settings-beta">Beta features</h2>
          <p class="settings__hint">Nearly finished features you can try early. Turn one off and it's hidden again; your files stay where they are.</p>
          <ul class="settings-features">${beta.map((feature) => featureCard(feature, on(feature.id))).join('')}</ul>
        </section>

        <section class="settings__section" aria-labelledby="settings-alpha"${alpha.length ? '' : ' hidden'}>
          <h2 id="settings-alpha">Alpha (experimental)</h2>
          <p class="settings-warning"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i> <span>Alpha features are still being built. They may change a lot, break, or lose work, so keep a copy of anything important.</span></p>
          <ul class="settings-features">${alpha.map((feature) => featureCard(feature, on(feature.id))).join('')}</ul>
        </section>
      </main>
    </div>`;

  const status = root.querySelector<HTMLElement>('[data-settings-status]')!;
  wireAccountMenu(root.querySelector('[data-settings-account]')!, { accountLabel, onSignOut });
  root.querySelector('[data-settings-signout]')!.addEventListener('click', onSignOut);

  const save = async (next: ReturnType<typeof currentSettings>, done: string, undo: () => void) => {
    status.textContent = 'Saving…';
    try {
      await saveSettings(store, next);
      status.textContent = done;
    } catch (error) {
      undo();
      status.textContent = `Couldn't save: ${errorMessage(error)}`;
    }
  };

  root.querySelectorAll<HTMLInputElement>('input[name="theme"]').forEach((input) => {
    input.addEventListener('change', () => {
      if (!input.checked) return;
      const previous = currentSettings().theme;
      const label = THEMES.find((t) => t.value === input.value)!.label;
      void save({ ...currentSettings(), theme: input.value as Theme }, `Theme set to ${label}.`, () => {
        root.querySelector<HTMLInputElement>(`input[name="theme"][value="${previous}"]`)!.checked = true;
      });
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-feature]').forEach((button) => {
    button.addEventListener('click', () => {
      const id = button.dataset.feature as FeatureId;
      const feature = FEATURES.find((f) => f.id === id)!;
      const turnOn = button.getAttribute('aria-checked') !== 'true';
      button.setAttribute('aria-checked', String(turnOn));
      void save(withFeature(currentSettings(), id, turnOn), `${feature.name} is ${turnOn ? 'on' : 'off'}.`, () => {
        button.setAttribute('aria-checked', String(!turnOn));
      });
    });
  });

  // Arriving from a switched-off feature's page: point at its switch.
  const target = window.location.hash ? root.querySelector<HTMLElement>(window.location.hash.replace(/[^#\w-]/g, '')) : null;
  if (target) {
    target.classList.add('is-target');
    target.scrollIntoView({ block: 'center' });
    target.querySelector<HTMLElement>('[data-feature]')?.focus();
  }
}

// The page for a feature that's switched off: where to turn it on. Files made
// with it are untouched.
export function mountFeatureOff(root: HTMLElement, id: FeatureId) {
  const feature = FEATURES.find((f) => f.id === id)!;
  const files = id === 'sheets' ? 'spreadsheets' : id === 'forms' ? 'forms' : 'files';
  const canTurnOn = STAGES[id] === 'alpha' || STAGES[id] === 'beta';
  document.title = `${feature.name} – ${APP_NAME}`;
  root.innerHTML = `
    <main class="feature-off">
      <i class="${feature.icon} feature-off__icon" aria-hidden="true"></i>
      <h1>${esc(feature.name)} is off ${stageTag(id)}</h1>
      <p>${canTurnOn
        ? `${esc(feature.name)} is ${STAGES[id] === 'alpha' ? 'an alpha' : 'a beta'} feature. Turn it on in Settings to use it. Any ${files} you've made are still saved.`
        : `${esc(feature.name)} isn't available right now. Any ${files} you've made are still saved.`}</p>
      <p class="feature-off__actions">
        ${canTurnOn ? `<a class="button button--primary" href="${SETTINGS_PATH}#feature-${id}"><i class="fa-solid fa-gear" aria-hidden="true"></i> Open Settings</a>` : ''}
        <a class="button" href="${APP_PATH}">Back to your files</a>
      </p>
    </main>`;
}
