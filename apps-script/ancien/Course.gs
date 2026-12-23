/**
 * ============================================================
 * COURSES.gs — Liste de courses (v2)
 * ============================================================
 * REMPLACE entièrement le fichier Courses.gs précédent.
 *
 * Nouveautés :
 *  - Chaque article a un rayon (Catégorie) et un magasin
 *  - Filtrage par magasin (plusieurs listes en une seule feuille)
 *  - Suggestions basées sur l'historique d'achats réels, même
 *    après avoir vidé les cochés (feuille séparée "Suggestions
 *    Courses" qui compte les occurrences dans le temps)
 * ============================================================ */

// ─── INITIALISATION DES FEUILLES ─────────────────────────────
function setupCoursesSheet(ss) {
  const sheet = ss.getSheetByName(SHEET_NAMES.COURSES);
  if (sheet.getLastRow() === 0) {
    const headers = ['ID', 'Article', 'Catégorie', 'Magasin', 'Coché', 'AjoutéLe', 'CochéLe'];
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#1a1a2e').setFontColor('#ffffff');
    sheet.setFrozenRows(1);
  }
}

function setupCoursesSuggestionsSheet(ss) {
  const sheet = ss.getSheetByName(SHEET_NAMES.COURSES_SUGGESTIONS);
  if (sheet.getLastRow() === 0) {
    const headers = ['Article', 'Catégorie', 'Magasin', 'NombreAchats', 'DernierAjout'];
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#1a1a2e').setFontColor('#ffffff');
    sheet.setFrozenRows(1);
  }
}

// Ajoute les réglages par défaut des rayons/magasins s'ils n'existent
// pas encore (appelé depuis setupSettingsSheet ou séparément).
function ensureCoursesSettingsDefaults() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.SETTINGS);
  const data = sheet.getDataRange().getValues();
  const keys = data.map(row => row[0]);

  if (keys.indexOf('courses_rayons') === -1) {
    sheet.appendRow(['courses_rayons', 'Frais,Épicerie,Boissons,Hygiène,Entretien,Surgelés,Autres']);
  }
  if (keys.indexOf('courses_magasins') === -1) {
    sheet.appendRow(['courses_magasins', 'Tous,Carrefour,Leclerc,Pharmacie']);
  }
}

// ─── RÉGLAGES (rayons + magasins) ────────────────────────────
function getCourseSettings() {
  const settings = getSettings();
  const rayons = (settings.courses_rayons || 'Frais,Épicerie,Boissons,Hygiène,Entretien,Surgelés,Autres')
    .split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  const magasins = (settings.courses_magasins || 'Tous,Carrefour,Leclerc,Pharmacie')
    .split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  return { success: true, data: { rayons: rayons, magasins: magasins } };
}

// ─── AJOUT D'UN ARTICLE ───────────────────────────────────────
// data = { item, categorie, magasin }
function addCourseItem(data) {
  try {
    const item = (data && data.item || '').trim();
    if (!item) throw new Error("L'article ne peut pas être vide");
    const categorie = (data && data.categorie || 'Autres').trim();
    const magasin = (data && data.magasin || 'Tous').trim();

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_NAMES.COURSES);

    const now = new Date().toISOString();
    const newRow = [generateId(), item, categorie, magasin, false, now, ''];
    sheet.appendRow(newRow);

    upsertSuggestion_(item, categorie, magasin);

    return {
      success: true,
      message: `"${item}" ajouté à la liste`,
      item: { id: newRow[0], item: item, categorie: categorie, magasin: magasin, coche: false, ajouteLe: now, cocheLe: '' }
    };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// ─── COCHER / DÉCOCHER UN ARTICLE ─────────────────────────────
function toggleCourseItem(id) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_NAMES.COURSES);
    const rows = sheet.getDataRange().getValues();
    const idStr = String(id).trim();

    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]).trim() === idStr) {
        const current = rows[i][4] === true || rows[i][4] === 'TRUE';
        const next = !current;
        sheet.getRange(i + 1, 5).setValue(next);
        sheet.getRange(i + 1, 7).setValue(next ? new Date().toISOString() : '');
        return { success: true, coche: next };
      }
    }
    return { success: false, error: 'Article introuvable' };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// ─── SUPPRESSION D'UN ARTICLE (erreur de saisie) ──────────────
function deleteCourseItem(id) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_NAMES.COURSES);
    const rows = sheet.getDataRange().getValues();
    const idStr = String(id).trim();

    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]).trim() === idStr) {
        sheet.deleteRow(i + 1);
        return { success: true, message: 'Article supprimé' };
      }
    }
    return { success: true, message: 'Article déjà supprimé ou introuvable' };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// ─── VIDER LES ARTICLES DÉJÀ COCHÉS ───────────────────────────
// Optionnellement filtré par magasin (si magasin fourni et != 'Tous',
// ne vide que les cochés de ce magasin-là).
function clearCheckedItems(magasin) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_NAMES.COURSES);
    const rows = sheet.getDataRange().getValues();
    let removed = 0;

    for (let i = rows.length - 1; i >= 1; i--) {
      const coche = rows[i][4] === true || rows[i][4] === 'TRUE';
      const rowMagasin = String(rows[i][3] || '');
      const matchMagasin = !magasin || magasin === 'Tous' || rowMagasin === magasin;
      if (coche && matchMagasin) {
        sheet.deleteRow(i + 1);
        removed++;
      }
    }
    return { success: true, message: removed + ' article(s) retiré(s)' };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// ─── LECTURE DE LA LISTE ──────────────────────────────────────
function getCourseItems() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.COURSES);
  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];

  return data.slice(1)
    .filter(row => row[0])
    .map(row => ({
      id: String(row[0]),
      item: String(row[1] || ''),
      categorie: String(row[2] || 'Autres'),
      magasin: String(row[3] || 'Tous'),
      coche: row[4] === true || row[4] === 'TRUE',
      ajouteLe: String(row[5] || ''),
      cocheLe: String(row[6] || '')
    }))
    .sort((a, b) => new Date(a.ajouteLe) - new Date(b.ajouteLe));
}

// ─── SUGGESTIONS (historique d'achats) ────────────────────────
// Incrémente le compteur d'un article, ou crée sa ligne s'il n'existe
// pas encore. Comparaison insensible à la casse pour regrouper
// "Lait" et "lait" par exemple.
function upsertSuggestion_(item, categorie, magasin) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.COURSES_SUGGESTIONS);
  const rows = sheet.getDataRange().getValues();
  const itemLower = item.trim().toLowerCase();
  const now = new Date().toISOString();

  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0] || '').trim().toLowerCase() === itemLower) {
      const count = (parseInt(rows[i][3]) || 0) + 1;
      sheet.getRange(i + 1, 4).setValue(count);
      sheet.getRange(i + 1, 5).setValue(now);
      // Garde le rayon/magasin le plus récent (l'usage a pu changer)
      sheet.getRange(i + 1, 2).setValue(categorie);
      sheet.getRange(i + 1, 3).setValue(magasin);
      return;
    }
  }
  sheet.appendRow([item.trim(), categorie, magasin, 1, now]);
}

// Renvoie les suggestions les plus fréquentes, éventuellement
// filtrées par un texte tapé (préfixe ou contient), pour
// l'autocomplétion au fil de la frappe. Exclut les articles déjà
// présents (non cochés) dans la liste courante pour ne pas
// suggérer un doublon.
function getCourseSuggestions(query) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_NAMES.COURSES_SUGGESTIONS);
    const rows = sheet.getDataRange().getValues();
    if (rows.length <= 1) return { success: true, data: [] };

    const currentItems = getCourseItems()
      .filter(function (i) { return !i.coche; })
      .map(function (i) { return i.item.trim().toLowerCase(); });

    const q = (query || '').trim().toLowerCase();

    let suggestions = rows.slice(1)
      .filter(function (row) { return row[0]; })
      .map(function (row) {
        return {
          item: String(row[0] || ''),
          categorie: String(row[1] || 'Autres'),
          magasin: String(row[2] || 'Tous'),
          nombreAchats: parseInt(row[3]) || 0,
          dernierAjout: String(row[4] || '')
        };
      })
      .filter(function (s) { return currentItems.indexOf(s.item.toLowerCase()) === -1; });

    if (q) {
      suggestions = suggestions.filter(function (s) { return s.item.toLowerCase().indexOf(q) !== -1; });
    }

    suggestions.sort(function (a, b) {
      // Priorité : commence par la recherche > nombre d'achats > récence
      if (q) {
        const aStarts = a.item.toLowerCase().indexOf(q) === 0;
        const bStarts = b.item.toLowerCase().indexOf(q) === 0;
        if (aStarts !== bStarts) return aStarts ? -1 : 1;
      }
      if (b.nombreAchats !== a.nombreAchats) return b.nombreAchats - a.nombreAchats;
      return new Date(b.dernierAjout) - new Date(a.dernierAjout);
    });

    return { success: true, data: suggestions.slice(0, 8) };
  } catch (e) {
    return { success: false, error: e.message, data: [] };
  }
}
