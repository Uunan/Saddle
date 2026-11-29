export type Language = 'tr' | 'en';

export interface Messages {
  appName: string;
  toastQuestion: string;
  toastOpen: string;
  toastNotNow: string;
  toastAlwaysHost: string;
  toastNeverHost: string;
  newProject: string;
  newSession: string;
  projects: string;
  sessions: string;
  settings: string;
  close: string;
  closeConfirmRunning: string;
  connectedTo: string;
  statusReady: string;
  statusGenerating: string;
  statusError: string;
  modeAsk: string;
  modeAuto: string;
  undo: string;
  stepCounter: string;
  send: string;
  stop: string;
  composerPlaceholder: string;
  toggleRightPanel: string;
  filesTab: string;
  viewerTab: string;
  diffTab: string;
  emptyTitle: string;
  emptyStep1: string;
  emptyStep2: string;
  emptyStep3: string;
  pickFolder: string;
  bindFolderOnHost: string;
  renewPermission: string;
  settingsTitle: string;
  settingsGeneral: string;
  settingsDiagnostics: string;
  languageLabel: string;
  themeLabel: string;
  themeDark: string;
  themeLight: string;
  themeSystem: string;
  defaultApprovalLabel: string;
  toastPrefLabel: string;
  toastPrefAsk: string;
  toastPrefAlways: string;
  toastPrefNever: string;
  maxStepsLabel: string;
  timeoutSecondsLabel: string;
  resetData: string;
  resetDataConfirm: string;
  save: string;
  cancel: string;
  applyAll: string;
  applySelected: string;
  reject: string;
  protocolErrorTitle: string;
  protocolRetryBtn: string;
  copyReport: string;
  copiedReport: string;
  sendTestPing: string;
  diagSelector: string;
  diagStatus: string;
  diagCount: string;
  diagFound: string;
  diagMissing: string;
  historyLabel: string;
  noFilesSelected: string;
  noDiffSelected: string;
  sampleWelcome: string;
}

const tr: Messages = {
  appName: 'Saddle',
  toastQuestion: 'Saddle açılsın mı?',
  toastOpen: 'Aç',
  toastNotNow: 'Şimdi değil',
  toastAlwaysHost: 'Bu sitede hep aç',
  toastNeverHost: 'Bu sitede bir daha sorma',
  newProject: 'Yeni proje',
  newSession: 'Yeni oturum',
  projects: 'Projeler',
  sessions: 'Oturumlar',
  settings: 'Ayarlar',
  close: 'Kapat',
  closeConfirmRunning: 'Çalışan bir ajan döngüsü var. Yine de Saddle kapatılsın mı?',
  connectedTo: 'Bağlı:',
  statusReady: 'hazır',
  statusGenerating: 'üretiyor',
  statusError: 'hata',
  modeAsk: 'Sor',
  modeAuto: 'Otomatik',
  undo: 'Geri al',
  stepCounter: 'adım {step}/{max}',
  send: 'Gönder',
  stop: 'Durdur',
  composerPlaceholder: 'İsteğinizi yazın… (Gönder: Enter, Yeni satır: Shift+Enter)',
  toggleRightPanel: 'Dosya panelini aç/kapat',
  filesTab: 'Dosyalar',
  viewerTab: 'Görüntüleyici',
  diffTab: 'Fark',
  emptyTitle: 'Yerel proje klasörünüzle başlayın',
  emptyStep1: '1. Sol menüden veya aşağıdan bir proje klasörü seçin.',
  emptyStep2: '2. İsteğe bağlı olarak kök dizine SADDLE.md ekleyin.',
  emptyStep3: '3. İsteğinizi yazın; değişiklikler onayınızla uygulansın.',
  pickFolder: 'Klasör seç',
  bindFolderOnHost: 'Bu sitede klasörü bağla',
  renewPermission: 'İzni yenile',
  settingsTitle: 'Ayarlar',
  settingsGeneral: 'Genel',
  settingsDiagnostics: 'Tanılama',
  languageLabel: 'Dil',
  themeLabel: 'Tema',
  themeDark: 'Koyu',
  themeLight: 'Açık',
  themeSystem: 'Sistem',
  defaultApprovalLabel: 'Varsayılan onay modu',
  toastPrefLabel: 'Bu sitedeki açılış sorusu',
  toastPrefAsk: 'Sor',
  toastPrefAlways: 'Hep aç',
  toastPrefNever: 'Bir daha sorma',
  maxStepsLabel: 'Maksimum adım',
  timeoutSecondsLabel: 'Zaman aşımı (sn)',
  resetData: 'Verileri sıfırla',
  resetDataConfirm: 'Tüm proje metadata ve oturumları silinsin mi?',
  save: 'Kaydet',
  cancel: 'İptal',
  applyAll: 'Tümünü uygula',
  applySelected: 'Seçilenleri uygula',
  reject: 'Reddet',
  protocolErrorTitle: 'Model protokole uymadı',
  protocolRetryBtn: 'Hatırlat ve tekrar dene',
  copyReport: 'Raporu kopyala',
  copiedReport: 'Rapor kopyalandı',
  sendTestPing: 'Test pingi gönder',
  diagSelector: 'Seçici',
  diagStatus: 'Durum',
  diagCount: 'Eşleşme',
  diagFound: 'Bulundu',
  diagMissing: 'Bulunamadı',
  historyLabel: 'Geçmiş',
  noFilesSelected: 'Önizlemek için bir dosya seçin.',
  noDiffSelected: 'Henüz gösterilecek bir değişiklik yok.',
  sampleWelcome: 'Başlamak için bir proje klasörü seçin ve isteğinizi yazın.',
};

const en: Messages = {
  appName: 'Saddle',
  toastQuestion: 'Open Saddle?',
  toastOpen: 'Open',
  toastNotNow: 'Not now',
  toastAlwaysHost: 'Always on this site',
  toastNeverHost: 'Never on this site',
  newProject: 'New project',
  newSession: 'New session',
  projects: 'Projects',
  sessions: 'Sessions',
  settings: 'Settings',
  close: 'Close',
  closeConfirmRunning: 'An agent run is in progress. Close Saddle anyway?',
  connectedTo: 'Connected to',
  statusReady: 'ready',
  statusGenerating: 'generating',
  statusError: 'error',
  modeAsk: 'Ask',
  modeAuto: 'Auto',
  undo: 'Undo',
  stepCounter: 'step {step}/{max}',
  send: 'Send',
  stop: 'Stop',
  composerPlaceholder: 'Describe your task… (Enter to send, Shift+Enter for newline)',
  toggleRightPanel: 'Toggle file panel',
  filesTab: 'Files',
  viewerTab: 'Viewer',
  diffTab: 'Diff',
  emptyTitle: 'Start with a local project folder',
  emptyStep1: '1. Pick a project folder from the sidebar or below.',
  emptyStep2: '2. Optionally add a SADDLE.md file at the project root.',
  emptyStep3: '3. Type a request and review diffs before applying.',
  pickFolder: 'Pick folder',
  bindFolderOnHost: 'Bind folder on this site',
  renewPermission: 'Renew permission',
  settingsTitle: 'Settings',
  settingsGeneral: 'General',
  settingsDiagnostics: 'Diagnostics',
  languageLabel: 'Language',
  themeLabel: 'Theme',
  themeDark: 'Dark',
  themeLight: 'Light',
  themeSystem: 'System',
  defaultApprovalLabel: 'Default approval mode',
  toastPrefLabel: 'Prompt on this site',
  toastPrefAsk: 'Ask',
  toastPrefAlways: 'Always open',
  toastPrefNever: 'Never ask again',
  maxStepsLabel: 'Max steps',
  timeoutSecondsLabel: 'Timeout (sec)',
  resetData: 'Reset data',
  resetDataConfirm: 'Delete all project metadata and sessions?',
  save: 'Save',
  cancel: 'Cancel',
  applyAll: 'Apply all',
  applySelected: 'Apply selected',
  reject: 'Reject',
  protocolErrorTitle: 'Model did not follow the protocol',
  protocolRetryBtn: 'Remind and retry',
  copyReport: 'Copy report',
  copiedReport: 'Report copied',
  sendTestPing: 'Send test ping',
  diagSelector: 'Selector',
  diagStatus: 'Status',
  diagCount: 'Matches',
  diagFound: 'Found',
  diagMissing: 'Missing',
  historyLabel: 'History',
  noFilesSelected: 'Select a file to inspect.',
  noDiffSelected: 'No diffs to display yet.',
  sampleWelcome: 'Pick a project folder and write a prompt to begin.',
};

const BUNDLES: Record<Language, Messages> = { tr, en };

export function getMessages(lang: Language): Messages {
  return BUNDLES[lang] ?? BUNDLES.tr;
}

export function formatMessage(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    key in vars ? String(vars[key]) : `{${key}}`,
  );
}
