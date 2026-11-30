const { app, BrowserWindow, ipcMain, Notification, Tray, Menu, nativeImage, shell, dialog, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const Logic = require('./src/logic');

if (!app.requestSingleInstanceLock()) { app.quit(); }

let win = null;
let tray = null;
let quitting = false;
let data = null;
const notified = new Set(); // keys of reminders already shown this run

const dataDir = () => app.getPath('userData');
const dataFile = () => path.join(dataDir(), 'job-tracker-data.json');
const docsDir = () => path.join(dataDir(), 'documents');

function loadData() {
  for (const f of [dataFile(), dataFile() + '.bak']) {
    try { return Logic.withDefaults(JSON.parse(fs.readFileSync(f, 'utf8'))); } catch (e) { /* try next */ }
  }
  return Logic.withDefaults(null);
}

function saveData(next) {
  data = Logic.withDefaults(next);
  fs.mkdirSync(dataDir(), { recursive: true });
  const tmp = dataFile() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  if (fs.existsSync(dataFile())) fs.copyFileSync(dataFile(), dataFile() + '.bak');
  fs.renameSync(tmp, dataFile());
  applySystemSettings();
  return true;
}

function applySystemSettings() {
  if (process.platform === 'win32' || process.platform === 'darwin') {
    try { app.setLoginItemSettings({ openAtLogin: !!data.settings.openAtLogin, args: ['--hidden'] }); } catch (e) { /* ignore */ }
  }
}

function showWindow(view) {
  if (!win) createWindow();
  win.show();
  win.focus();
  if (view) win.webContents.send('navigate', view);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 760,
    minHeight: 520,
    title: 'Job Tracker',
    icon: path.join(__dirname, 'build', 'icon.png'),
    show: !process.argv.includes('--hidden'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  // Open web links in the normal browser, not inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); shell.openExternal(url); } });
  win.on('close', (e) => {
    if (!quitting && tray && data.settings.keepInTray) { e.preventDefault(); win.hide(); }
  });
  win.on('closed', () => { win = null; });
}

function createTray() {
  try {
    const img = nativeImage.createFromPath(path.join(__dirname, 'build', 'tray.png'));
    tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img);
    tray.setToolTip('Job Tracker');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Job Tracker', click: () => showWindow() },
      { label: 'Today', click: () => showWindow('today') },
      { type: 'separator' },
      { label: 'Quit', click: () => { quitting = true; app.quit(); } }
    ]));
    tray.on('click', () => showWindow());
  } catch (e) { tray = null; }
}

function notify(key, title, body, view = 'today') {
  if (notified.has(key) || !Notification.isSupported()) return;
  notified.add(key);
  const n = new Notification({ title, body, icon: path.join(__dirname, 'build', 'icon.png') });
  n.on('click', () => showWindow(view));
  n.show();
}

function checkReminders() {
  if (!data || !data.settings.notifications) return;
  const today = Logic.todayStr();
  const now = new Date();

  const due = Logic.dueFollowUps(data, today);
  if (due.length) {
    const names = due.slice(0, 4).map(j => j.company || 'Untitled').join(', ') + (due.length > 4 ? ` +${due.length - 4} more` : '');
    notify(`fu:${today}:${due.map(j => j.id).sort().join(',')}`,
      due.length === 1 ? 'Time to follow up' : `${due.length} follow-ups are due`, names);
  }

  const lead = (Number(data.settings.interviewReminderMinutes) || 60) * 60000;
  for (const job of data.jobs) for (const iv of job.interviews || []) {
    const at = Logic.parseDateTime(iv.at);
    if (!at) continue;
    const diff = at - now;
    if (diff > 0 && diff <= lead) {
      const mins = Math.max(1, Math.round(diff / 60000));
      notify(`iv:${iv.id}:${iv.at}`, `Interview in ${mins} min — ${job.company}`,
        `${iv.type || 'Interview'}${iv.participants ? ' with ' + iv.participants : ''}`);
    }
  }

  const owed = Logic.thankYousOwed(data);
  if (owed.length) {
    notify(`ty:${today}:${owed.map(o => o.iv.id).sort().join(',')}`, 'Send a thank-you note',
      owed.map(o => o.job.company).join(', '));
  }
}

ipcMain.handle('data:load', () => data);
ipcMain.handle('data:save', (e, next) => { saveData(next); checkReminders(); return true; });
ipcMain.handle('app:info', () => ({ dataFile: dataFile(), docsDir: docsDir(), platform: process.platform, desktop: true }));
ipcMain.handle('clipboard:write', (e, text) => { clipboard.writeText(String(text)); return true; });
ipcMain.handle('open:link', async (e, link) => {
  link = String(link || '').trim();
  if (!link) return false;
  if (/^(https?:|mailto:|tel:)/i.test(link)) { await shell.openExternal(link); return true; }
  const p = link.replace(/^file:\/\//i, '');
  const err = await shell.openPath(p);
  return !err;
});
ipcMain.handle('open:folder', (e, p) => { shell.showItemInFolder(p || dataFile()); return true; });
// Copy a document into the tracker's own folder so it stays with the job even if the original moves.
ipcMain.handle('doc:attach', async (e, jobId) => {
  const r = await dialog.showOpenDialog(win, { title: 'Attach a document', properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return null;
  const src = r.filePaths[0];
  const dir = path.join(docsDir(), String(jobId).replace(/[^\w-]/g, ''));
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, path.basename(src));
  fs.copyFileSync(src, dest);
  return { path: dest, name: path.basename(src) };
});
// Just remember where a file or folder lives on the computer (no copy).
ipcMain.handle('doc:pick', async (e, folder) => {
  const r = await dialog.showOpenDialog(win, { title: folder ? 'Choose a folder' : 'Choose a file', properties: [folder ? 'openDirectory' : 'openFile'] });
  if (r.canceled || !r.filePaths[0]) return null;
  return { path: r.filePaths[0], name: path.basename(r.filePaths[0]) };
});
ipcMain.handle('file:export', async (e, { name, content }) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: name });
  if (r.canceled || !r.filePath) return false;
  fs.writeFileSync(r.filePath, content);
  return true;
});
ipcMain.handle('file:import', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Job Tracker backup', extensions: ['json'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  return fs.readFileSync(r.filePaths[0], 'utf8');
});

app.on('second-instance', () => showWindow());
app.on('before-quit', () => { quitting = true; });
app.on('activate', () => showWindow());
app.on('window-all-closed', () => { if (process.platform !== 'darwin' && !tray) app.quit(); });

app.whenReady().then(() => {
  if (process.platform === 'win32') app.setAppUserModelId('com.personal.jobtracker');
  data = loadData();
  createWindow();
  createTray();
  setTimeout(checkReminders, 5000);
  setInterval(checkReminders, 60 * 1000);
});
