// Feature flags. Each feature has a stage, set in app.config.json ("features")
// and changed by editing it and deploying:
// - off: hidden from everyone, and nobody can turn it on.
// - alpha: off unless a person turns it on in Settings, under "Alpha
//   (experimental)", which warns that it may change or lose work.
// - beta: the same, under "Beta".
// - on: shipped to everyone; the toggle is gone.
// A person's choices live in their settings record (cc.coffeencode.docs.settings/self
// in their private space). Flags only gate the owner's side: answering a form
// and opening a shared link work for everyone, whatever the owner has chosen.

export type Stage = 'off' | 'alpha' | 'beta' | 'on';
export type FeatureId = 'docSharing' | 'sheets' | 'forms' | 'decks' | 'cellMerging' | 'socialEmbeds' | 'templates' | 'formLogic' | 'hiddenScores' | 'responseCopy' | 'icons' | 'groups' | 'atmosphereGroups' | 'liveEditing' | 'ownDevices' | 'customDomains' | 'publishing' | 'images' | 'privateFiles';
export type Theme = 'system' | 'light' | 'dark';

export type Feature = { id: FeatureId; name: string; icon: string; description: string };

// In the order Settings lists them.
export const FEATURES: Feature[] = [
  {
    id: 'docSharing',
    name: 'Sharing in AT Docs',
    icon: 'fa-solid fa-user-plus',
    description: 'Share a document with a link, so anyone can read it, download it or, if you allow it, comment. A shared copy is public on your account.',
  },
  {
    id: 'sheets',
    name: 'AT Sheets',
    icon: 'fa-solid fa-table',
    description: 'Spreadsheets with formulas, CSV and Excel import, version history and sharing by link.',
  },
  {
    id: 'forms',
    name: 'AT Forms',
    icon: 'fa-solid fa-clipboard-list',
    description: 'Make forms and surveys, collect answers from anyone with an Atmosphere account, and see the results.',
  },
  {
    id: 'decks',
    name: 'AT Deck',
    icon: 'fa-solid fa-person-chalkboard',
    description: 'Presentations with themes, drawing, charts, transitions, animations and a presenter view. Opens and saves PowerPoint files, and shares by link.',
  },
  {
    id: 'cellMerging',
    name: 'Merged cells in AT Sheets',
    icon: 'fa-solid fa-arrows-left-right-to-line',
    description: 'Merge a block of cells into one, for titles and grouped headings. Needs AT Sheets turned on. Merges carry over to and from Excel files.',
  },
  {
    id: 'socialEmbeds',
    name: 'Social embeds in AT Docs',
    icon: 'fa-solid fa-photo-film',
    description: 'Embed posts and videos from X, Facebook, YouTube and Mastodon in a document, from an Embed menu or by pasting a link. X, Facebook and YouTube load only when a reader clicks.',
  },
  {
    id: 'templates',
    name: 'Templates',
    icon: 'fa-solid fa-shapes',
    description: 'Save a document, spreadsheet, form or presentation as a template and start new ones from it, or from a few ready-made ones. Templates are private unless you publish one, which gives it a public link.',
  },
  {
    id: 'formLogic',
    name: 'Logic in AT Forms',
    icon: 'fa-solid fa-code-branch',
    description: 'Send people to different pages and endings depending on what they answer, and show, hide or require questions. Needs AT Forms turned on. Forms that already use logic keep working if you turn this off.',
  },
  {
    id: 'hiddenScores',
    name: 'Hidden scores in AT Forms',
    icon: 'fa-solid fa-eye-slash',
    description: 'Keep scores from respondents until a form closes, and see whether responses were changed afterwards. Needs AT Forms and Logic in AT Forms turned on. Forms already hiding scores keep doing so if you turn this off.',
  },
  {
    id: 'responseCopy',
    name: 'Email copies in AT Forms',
    icon: 'fa-solid fa-envelope',
    description: 'Let people have a copy of their response emailed to them. Needs AT Forms turned on. Each form has its own switch, in its settings.',
  },
  {
    id: 'icons',
    name: 'Icons',
    icon: 'fa-brands fa-font-awesome',
    description: 'Put Font Awesome icons in documents, spreadsheets, forms, presentations and comments, and beside a group’s name. Searching for one, and opening anything with icons other than a presentation, contacts Font Awesome.',
  },
  {
    id: 'groups',
    name: 'Groups',
    icon: 'fa-solid fa-users',
    description: 'Work on documents, spreadsheets, forms and presentations with other people, and share templates and brand kits. You add people by their handle.',
  },
  {
    id: 'atmosphereGroups',
    name: 'Atmosphere Groups',
    icon: 'fa-solid fa-people-group',
    description: 'Keep files in a group from atmospheregroups.org, which can have several admins and works in other apps too. Needs Groups turned on. Whoever runs the group\'s host could read its files.',
  },
  {
    id: 'liveEditing',
    name: 'Live editing',
    icon: 'fa-solid fa-user-group',
    description: 'Work on a document, spreadsheet, form or presentation at the same time as other people: share one with a friend by their handle, or use it in groups you make. The people you add don\'t need to turn anything on. What you already edit together stays that way if you turn this off.',
  },
  {
    id: 'ownDevices',
    name: 'Live editing across your devices',
    icon: 'fa-solid fa-laptop',
    description: 'Open one of your own files on two devices, or in two tabs, and what you type in one shows up in the other. Needs live editing, and uses your hours for it while both are open.',
  },
  {
    id: 'customDomains',
    name: 'Custom domains',
    icon: 'fa-solid fa-globe',
    description: 'Serve shared documents, spreadsheets and forms from your own domain. Domains you\'ve added keep working if you turn this off.',
  },
  {
    id: 'publishing',
    name: 'Publishing',
    icon: 'fa-solid fa-newspaper',
    description: 'Publish a document as a post, in a publication with its own page here or one you have in an app like Leaflet. Posts use Standard.site, so other Atmosphere apps can find them. What you publish is public, and stays up if you turn this off.',
  },
  {
    id: 'images',
    name: 'Images',
    icon: 'fa-solid fa-images',
    description: 'Upload photos and other images, or whole folders of them, and look at them here. Each is encrypted in your browser first. Only your account can open them, though its host could too.',
  },
  {
    id: 'privateFiles',
    name: 'Private files',
    icon: 'fa-solid fa-file-shield',
    description: 'Upload files of any kind, or encrypt ones already here, with a password you choose. They\'re encrypted in your browser, and only the password opens them, so not even your account\'s host can. A forgotten password can\'t be recovered.',
  },
];

const STAGES: Stage[] = ['off', 'alpha', 'beta', 'on'];
const isStage = (value: unknown): value is Stage => STAGES.includes(value as Stage);
export const isFeatureId = (value: unknown): value is FeatureId => FEATURES.some((feature) => feature.id === value);

// The stages from the config. A feature the config leaves out, or gives an
// unknown stage, is off.
export function stagesFrom(config: unknown): Record<FeatureId, Stage> {
  const raw = config && typeof config === 'object' ? config as Record<string, unknown> : {};
  return Object.fromEntries(FEATURES.map(({ id }) => [id, isStage(raw[id]) ? raw[id] : 'off'])) as Record<FeatureId, Stage>;
}

// Whether the Templates row above the list of documents, spreadsheets, forms
// or presentations is closed.
export const HIDE_TEMPLATES = ['hideTemplates', 'hideSheetTemplates', 'hideFormTemplates', 'hideDeckTemplates'] as const;
export type HideTemplates = (typeof HIDE_TEMPLATES)[number];
// While editing together: not seeing other people's mouse pointers, and not
// showing them yours.
export const HIDE_CURSORS = ['hideCursors', 'hideMyCursor'] as const;
export type HideCursors = (typeof HIDE_CURSORS)[number];
// Which way around someone types dates, when it isn't what's usual where they are.
export type DateOrder = 'dmy' | 'mdy';
export type Settings = { theme: Theme; features: FeatureId[]; dateOrder?: DateOrder } & Record<HideTemplates | HideCursors, boolean>;
export const DEFAULT_SETTINGS: Settings = { theme: 'system', features: [], hideCursors: false, hideMyCursor: false, hideTemplates: false, hideSheetTemplates: false, hideFormTemplates: false, hideDeckTemplates: false };

export const themeFrom = (value: unknown): Theme => (value === 'light' || value === 'dark' ? value : 'system');

// A settings record (or a cached copy of one), read leniently.
export function settingsFrom(value: unknown): Settings {
  const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const features = Array.isArray(raw.features) ? [...new Set(raw.features.filter(isFeatureId))] : [];
  const [hideTemplates, hideSheetTemplates, hideFormTemplates, hideDeckTemplates] = HIDE_TEMPLATES.map((key) => raw[key] === true);
  return { theme: themeFrom(raw.theme), features, hideCursors: raw.hideCursors === true, hideMyCursor: raw.hideMyCursor === true, hideTemplates, hideSheetTemplates, hideFormTemplates, hideDeckTemplates, ...(raw.dateOrder === 'dmy' || raw.dateOrder === 'mdy' ? { dateOrder: raw.dateOrder } : {}) };
}

export function isEnabled(id: FeatureId, stages: Record<FeatureId, Stage>, settings: Settings): boolean {
  const stage = stages[id];
  if (stage === 'on') return true;
  if (stage === 'off') return false;
  return settings.features.includes(id);
}

// The features a person can switch, by section.
export const togglable = (stages: Record<FeatureId, Stage>, stage: 'alpha' | 'beta') =>
  FEATURES.filter((feature) => stages[feature.id] === stage);

export function withFeature(settings: Settings, id: FeatureId, on: boolean): Settings {
  const features = settings.features.filter((f) => f !== id);
  return { ...settings, features: on ? [...features, id] : features };
}
