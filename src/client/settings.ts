import { APP_NAME } from './config.ts';
import { APP_PATH } from './routes.ts';

// Settings at /app/settings. This is a placeholder until the real page is
// built: it only gives a way back to the files.
export function mountSettings(root: HTMLElement) {
  document.title = `Settings – ${APP_NAME}`;
  root.innerHTML = `
    <main class="settings-temp">
      <a class="settings-temp__back" href="${APP_PATH}"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i> Back to your files</a>
      <h1>Settings</h1>
      <p>Settings are coming soon.</p>
    </main>`;
}
