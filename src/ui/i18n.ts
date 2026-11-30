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
  statusSending: string;
  statusParsing: string;
  statusApproval: string;
  statusApplying: string;
  statusFeedback: string;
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
  allowCmdSession: string;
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
  approvalTitle: string;
  blockerLogin: string;
  blockerRateLimit: string;
  blockerCaptcha: string;
  blockerError: string;
  retryBtn: string;
  noProjectsYet: string;
  emptyProjectTree: string;
  bindNeededHint: string;
  permissionNeededHint: string;
  protocolExhaustedHint: string;
  changedBadge: string;
  previewTab: string;
  noIndexHtml: string;
  noHistoryYet: string;
  historyRestore: string;
  filesFilterPlaceholder: string;
  refreshFiles: string;
  bridgeTitle: string;
  bridgeUrlLabel: string;
  bridgeTokenLabel: string;
  bridgeTestBtn: string;
  bridgeConnected: string;
  bridgeDisconnected: string;
  bridgeShortLabel: string;
  bridgeHintText: string;
  previewErrorsTitle: string;
  sendErrorsToAgent: string;
  clearErrors: string;
  charCountUnit: string;
  filesChangedLabel: string;
  reviewLabel: string;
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
  statusSending: 'gönderiliyor',
  statusParsing: 'ayrıştırılıyor',
  statusApproval: 'onay bekliyor',
  statusApplying: 'uygulanıyor',
  statusFeedback: 'sonuç iletiliyor',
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
  allowCmdSession: 'Bu komuta oturumda izin ver',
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
  approvalTitle: 'Değişiklikleri ve komutları onayla',
  blockerLogin: 'Sitede oturum açmanız gerekiyor. Saddle’ı kapatıp giriş yaptıktan sonra tekrar açın.',
  blockerRateLimit: 'Site kullanım/hız sınırına ulaşıldı. Bir süre bekleyip tekrar deneyin.',
  blockerCaptcha: 'Site doğrulama (CAPTCHA) istiyor. Doğrulamayı site üzerinde tamamlayın.',
  blockerError: 'Sitede bir hata mesajı algılandı. Alttaki sohbet sayfasını kontrol edin.',
  retryBtn: 'Tekrar dene',
  noProjectsYet: 'Henüz proje yok.',
  emptyProjectTree: 'Klasör boş.',
  bindNeededHint: 'Bu proje başka bir sitede oluşturuldu. Dosyalara erişmek için klasörü bu sitede bağlayın.',
  permissionNeededHint: 'Tarayıcı yeniden başlatıldığı için klasör izni yenilenmelidir.',
  protocolExhaustedHint: 'Model art arda 2 kez protokole uymadı. İsteğinizi netleştirip tekrar deneyin.',
  changedBadge: 'D',
  previewTab: 'Önizleme',
  noIndexHtml: 'Önizlemek için kök dizinde index.html bulunamadı.',
  noHistoryYet: 'Henüz geri alınabilecek bir değişiklik yok.',
  historyRestore: 'Bu adımı geri al',
  filesFilterPlaceholder: 'Dosya ara…',
  refreshFiles: 'Yenile',
  bridgeTitle: 'Terminal Köprüsü (Opsiyonel)',
  bridgeUrlLabel: 'Köprü URL',
  bridgeTokenLabel: 'Erişim Tokenı',
  bridgeTestBtn: 'Bağlantıyı test et',
  bridgeConnected: 'Bağlı',
  bridgeDisconnected: 'Bağlı değil',
  bridgeShortLabel: 'Terminal',
  bridgeHintText: 'Gerçek test/build komutları için proje klasöründe `npm run bridge -- --dir <klasör>` çalıştırın.',
  previewErrorsTitle: 'Çalışma zamanı hataları',
  sendErrorsToAgent: 'Hatayı ajana gönder',
  clearErrors: 'Temizle',
  charCountUnit: 'karakter',
  filesChangedLabel: 'dosya değişti',
  reviewLabel: 'İncele',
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
  statusSending: 'sending',
  statusParsing: 'parsing',
  statusApproval: 'awaiting approval',
  statusApplying: 'applying',
  statusFeedback: 'sending results',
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
  allowCmdSession: 'Allow this command for session',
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
  approvalTitle: 'Approve file changes and commands',
  blockerLogin: 'Login required on the host site. Sign in on the underlying page and retry.',
  blockerRateLimit: 'Host rate limit reached. Wait a moment and retry.',
  blockerCaptcha: 'Host requires CAPTCHA verification. Complete it on the underlying page.',
  blockerError: 'Host reported an error banner. Check the underlying chat page.',
  retryBtn: 'Retry',
  noProjectsYet: 'No projects yet.',
  emptyProjectTree: 'Folder is empty.',
  bindNeededHint: 'This project was created on another host. Bind the folder on this site.',
  permissionNeededHint: 'Folder permission lapsed after browser restart; renew permission to continue.',
  protocolExhaustedHint: 'Model failed the protocol twice in a row. Clarify your prompt and try again.',
  changedBadge: 'M',
  previewTab: 'Preview',
  noIndexHtml: 'No index.html found at project root to preview.',
  noHistoryYet: 'No recorded changes to undo yet.',
  historyRestore: 'Revert this batch',
  filesFilterPlaceholder: 'Filter files…',
  refreshFiles: 'Refresh',
  bridgeTitle: 'Terminal Bridge (Optional)',
  bridgeUrlLabel: 'Bridge URL',
  bridgeTokenLabel: 'Access Token',
  bridgeTestBtn: 'Test connection',
  bridgeConnected: 'Connected',
  bridgeDisconnected: 'Not connected',
  bridgeShortLabel: 'Terminal',
  bridgeHintText: 'Run `npm run bridge -- --dir <folder>` to allow real test/build execution.',
  previewErrorsTitle: 'Runtime errors',
  sendErrorsToAgent: 'Send error to agent',
  clearErrors: 'Clear',
  charCountUnit: 'characters',
  filesChangedLabel: 'files changed',
  reviewLabel: 'Review',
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
