/**
 * Gmail Attachments API (Google Apps Script, standalone project, deployed once for the company
 * by the shared mailbox account that receives all pre-alerts).
 *
 * Claude's Gmail connector can read emails but cannot download attachments. This small,
 * private web API lists an email's attachments and saves them straight into Drive, so the
 * files never pass through Claude. It only reads mail. A daily trigger trashes old attachments.
 *
 * Saving, deleting and cleanup only work inside SETTINGS.attachmentsFolder and its subfolders;
 * a "folder" anywhere else is an error.
 *
 * Every call is a POST with JSON and must carry the secret key.
 * "folder" is optional everywhere. It is a path of folder names from My Drive
 * ("email_attachments_for_claude/RALERT-695-60488912"), and its first part may instead be
 * a folder ID or link, which is how a folder shared by a coworker is reached
 * ("1AbC...xyz/RALERT-695-60488912"). Missing folders are created.
 * Without "folder", files go to <SETTINGS.attachmentsFolder>/<subject without Fwd:/Re:>.
 *
 *   {"key": "...", "action": "listAttachments", "messageId": "19f4d1e8f0a3bd67"}
 *     -> {"subject", "from", "date", "folder" (the default folder name),
 *         "attachments": [{"name", "mimeType", "size"}]}
 *   {"key": "...", "action": "saveAttachments", "messageId": "...", "names": ["optional"], "folder": "optional"}
 *     -> {"folder": {"name", "id", "url"},
 *         "files": [{"name", "id", "url", "status": "saved" | "already there"}]}
 *     Saves the named attachments, or all of them when "names" is left out. A file whose
 *     name is already in the folder is skipped.
 *   {"key": "...", "action": "deleteAttachments", "messageId": "...", "names": ["optional"], "folder": "optional"}
 *     -> {"folder": {"name", "id", "url"}, "files": [{"name", "status": "deleted" | "not there"}]}
 *     Moves this email's saved attachments (the named ones, or all) from the folder to the
 *     Drive trash, where they can be restored for 30 days. Other files are never touched.
 *   {"key": "...", "action": "cleanupAttachments", "days": optional, "dryRun": optional}
 *     -> {"days", "cutoff", "dryRun", "trashed": ["subfolder/file name", ...]}
 *     Trashes every file in the attachments folder (all levels) saved more than "days" days ago
 *     (default SETTINGS.keepDays; 0 = everything), then subfolders left empty. The attachments
 *     folder itself stays. With "dryRun": true it only lists what it would trash.
 *     The daily trigger runs this with the default.
 *
 * Sharing: the script runs as the deploying account, so it reads that account's Gmail and every
 * file it saves is owned by that account, whoever called it. Put the shared folder's ID in
 * SETTINGS.attachmentsFolder (the deploying account must be an editor of it) and share that
 * folder, plus the key file, with the group that uses the plugin. Anyone holding the key can
 * save or trash attachments for any email; trashed files sit in the deploying account's trash.
 *
 * One-time setup (once, signed in to the shared mailbox account):
 *   1. script.google.com > New project. Paste this file and click Save.
 *      Edit SETTINGS below if you want other folders (a shared folder: paste its ID).
 *   2. Choose `setup` in the function menu, click Run, allow the permissions.
 *   3. Deploy > New deployment > type "Web app", Execute as "Me", Who has access "Anyone",
 *      Deploy. Copy the Web app URL (it ends in /exec) into SETTINGS.webAppUrl, Save, and
 *      run `setup` again. Google only tells the script its /dev test link, which Claude
 *      cannot call, so the link has to be pasted in once.
 *   4. Choose `installCleanupTrigger` in the function menu and click Run (once). Cleanup then
 *      runs every day around 3 AM (script time zone).
 *   After changing the code: Deploy > Manage deployments > edit > Version "New version".
 */

const SETTINGS = {
  // The deployment's Web app URL, ending in /exec (Deploy > Manage deployments).
  webAppUrl: '',
  // Where `setup` saves the web app link and key (folder name in My Drive, or a folder ID).
  assetsFolder: '1niXn7QSz51h_KNWvQAAazY1KZU7kApGe', // assests_for_googlesheet_automation (owner air@)
  // Default parent for saved attachments (folder name in My Drive, or a shared folder's ID).
  attachmentsFolder: '1tRwh12d_Z0ouV8nNH_Ebhxsno7CCm5D6', // email_attachments_for_claude (shared, owner air@)
  // Cleanup keeps files saved in the last keepDays days (the API's "days" overrides it per call).
  keepDays: 7,
};
const KEY_FILE = 'gmail_attachments_api_key (do not share)';

function setup() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('KEY')) props.setProperty('KEY', Utilities.getUuid() + Utilities.getUuid());
  writeAsset(KEY_FILE, JSON.stringify({
    url: webAppUrl(SETTINGS.webAppUrl),
    key: props.getProperty('KEY'),
    account: Session.getActiveUser().getEmail(),
  }), SETTINGS.assetsFolder);
}

function webAppUrl(pasted) {
  const url = String(pasted || '').trim();
  if (!url) return '(paste the Web app URL ending in /exec into the script, then run setup again)';
  if (!/\/exec$/.test(url)) {
    throw new Error('Paste the Web app URL ending in /exec (Deploy > Manage deployments) into the web app URL setting, then run setup again.');
  }
  return url;
}

function doPost(e) {
  const out = obj => ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
  try {
    const req = JSON.parse(e.postData.contents);
    if (!req.key || req.key !== PropertiesService.getScriptProperties().getProperty('KEY')) {
      return out({ ok: false, error: 'Bad key.' });
    }
    if (req.action === 'cleanupAttachments') return out({ ok: true, ...cleanupAttachments(req.days, req.dryRun) });
    if (!req.messageId) throw new Error('Request needs "messageId".');
    const msg = GmailApp.getMessageById(req.messageId);

    if (req.action === 'listAttachments') return out({ ok: true, ...listAttachments(msg) });
    if (req.action === 'saveAttachments') return out({ ok: true, ...saveAttachments(msg, req.names, req.folder) });
    if (req.action === 'deleteAttachments') return out({ ok: true, ...deleteAttachments(msg, req.names, req.folder) });
    return out({ ok: false, error: 'Unknown action.' });
  } catch (err) {
    return out({ ok: false, error: err.message });
  }
}

// ---------- actions ----------

function listAttachments(msg) {
  return {
    subject: msg.getSubject(),
    from: msg.getFrom(),
    date: msg.getDate().toISOString(),
    folder: SETTINGS.attachmentsFolder + '/' + emailFolderName(msg),
    attachments: attachmentsOf(msg).map(f => ({ name: f.getName(), mimeType: f.getContentType(), size: f.getSize() })),
  };
}

function saveAttachments(msg, names, folderPath) {
  const folder = targetFolder(msg, folderPath);
  const files = pickAttachments(msg, names).map(blob => {
    const found = live(folder.getFilesByName(blob.getName()))[0];
    const file = found || folder.createFile(blob.copyBlob());
    return { name: file.getName(), id: file.getId(), url: file.getUrl(), status: found ? 'already there' : 'saved' };
  });
  return { folder: folderInfo(folder), files: files };
}

function deleteAttachments(msg, names, folderPath) {
  const folder = targetFolder(msg, folderPath);
  const files = pickAttachments(msg, names).map(blob => {
    const existing = live(folder.getFilesByName(blob.getName()));
    existing.forEach(f => f.setTrashed(true));
    return { name: blob.getName(), status: existing.length ? 'deleted' : 'not there' };
  });
  return { folder: folderInfo(folder), files: files };
}

function cleanupAttachments(days, dryRun) {
  days = days === undefined || days === null || days === '' ? SETTINGS.keepDays : Number(days);
  if (!(days >= 0)) throw new Error('"days" must be a number, 0 or more.');
  const cutoff = Date.now() - days * 24 * 3600 * 1000;
  const trashed = [];
  // Returns how many items stay in the folder.
  const clean = (folder, path) => {
    let kept = 0;
    live(folder.getFiles()).forEach(f => {
      if (f.getDateCreated().getTime() >= cutoff) { kept++; return; }
      if (!dryRun) f.setTrashed(true);
      trashed.push(path + f.getName());
    });
    live(folder.getFolders()).forEach(sub => {
      const subPath = path + sub.getName() + '/';
      if (clean(sub, subPath) || sub.getDateCreated().getTime() >= cutoff) { kept++; return; }
      if (!dryRun) sub.setTrashed(true);
      trashed.push(subPath);
    });
    return kept;
  };
  clean(attachmentsRoot(), '');
  return { days: days, cutoff: new Date(cutoff).toISOString(), dryRun: !!dryRun, trashed: trashed };
}

// Time trigger handler: cleanup with the default days.
function dailyCleanup() {
  console.log(JSON.stringify(cleanupAttachments()));
}

function installCleanupTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'dailyCleanup')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('dailyCleanup').timeBased().everyDays(1).atHour(3).create();
}

// ---------- helpers ----------

function writeAsset(name, text, folderSpec) {
  const folder = openPath(folderSpec || SETTINGS.assetsFolder);
  const files = folder.getFilesByName(name);
  if (!files.hasNext()) return folder.createFile(name, text, MimeType.PLAIN_TEXT);
  const file = files.next();
  if (file.getMimeType() === MimeType.GOOGLE_DOCS) DocumentApp.openById(file.getId()).getBody().setText(text);
  else file.setContent(text);
}

function attachmentsOf(msg) {
  return msg.getAttachments({ includeInlineImages: false });
}

// The named attachments (all when no names are given); an unknown name is an error.
function pickAttachments(msg, names) {
  const all = attachmentsOf(msg);
  if (!names || !names.length) return all;
  return names.map(name => {
    const blob = all.find(f => f.getName() === name);
    if (!blob) throw new Error('No attachment named "' + name + '" in this email.');
    return blob;
  });
}

// Same for every worker's copy of the email, so a shared folder holds each email once.
function emailFolderName(msg) {
  return msg.getSubject().replace(/^\s*((fwd?|fw|re|转发|回复)\s*[:：]\s*)+/i, '').replace(/[\/\\]/g, '-').trim()
    || ('(no subject) ' + msg.getId());
}

function targetFolder(msg, folderPath) {
  return openPath(folderPath || SETTINGS.attachmentsFolder + '/' + emailFolderName(msg), attachmentsRoot().getId());
}

function attachmentsRoot() {
  return openPath(SETTINGS.attachmentsFolder);
}

// Throws unless folder is the folder rootId or inside it (checked by IDs, up the parents).
function assertInside(folder, rootId) {
  const seen = {};
  const queue = [folder];
  while (queue.length) {
    const f = queue.shift();
    if (f.getId() === rootId) return;
    if (seen[f.getId()]) continue;
    seen[f.getId()] = true;
    const parents = f.getParents();
    while (parents.hasNext()) queue.push(parents.next());
  }
  throw new Error('Folder "' + folder.getName() + '" is outside the attachments folder.');
}

// Items from a Drive iterator, without trashed ones (getFilesByName also returns trashed files).
function live(it) {
  const out = [];
  while (it.hasNext()) { const x = it.next(); if (!x.isTrashed()) out.push(x); }
  return out;
}

// "a/b/c" from My Drive, or "<folder ID or link>/b/c". Creates missing folders.
// With rootId, the result must be inside that folder; nothing is created outside it.
function openPath(path, rootId) {
  // A pasted link becomes its ID: ".../drive/folders/<ID>?usp=sharing" -> "<ID>".
  const parts = String(path).replace(/^.*\/folders\/([-\w]+)[^\/]*/, '$1')
    .split('/').map(p => p.trim()).filter(p => p);
  let folder = DriveApp.getRootFolder();
  if (parts.length && /^[-\w]{25,}$/.test(parts[0])) {
    try { folder = DriveApp.getFolderById(parts[0]); parts.shift(); } catch (e) { /* a long folder name, not an ID */ }
  }
  parts.forEach(name => {
    const found = live(folder.getFoldersByName(name))[0];
    if (!found && rootId) assertInside(folder, rootId);
    folder = found || folder.createFolder(name);
  });
  if (rootId) assertInside(folder, rootId);
  return folder;
}

function folderInfo(folder) {
  return { name: folder.getName(), id: folder.getId(), url: folder.getUrl() };
}
