/**
 * ============================================================
 * FAMILY BUDGET MANAGER - Google Apps Script Backend
 * Version: 1.0.0
 * ============================================================
 * Architecture:
 *   - Code.gs      : Point d'entrée, routing, initialisation
 *   - Members.gs   : Gestion des membres
 *   - Expenses.gs  : Gestion des dépenses
 *   - Calculations.gs : Calculs financiers & répartition
 *   - Reports.gs   : Rapports mensuels & historique
 *   - Remboursements.gs : Suivi des remboursements entre membres
 *   - Courses.gs   : Liste de courses (rayons, magasins, suggestions)
 *   - Api.gs       : Route HTTP JSON pour l'app mobile
 * ============================================================
 */

// ─── CONSTANTES GLOBALES ────────────────────────────────────
const SHEET_NAMES = {
  TRANSACTIONS:         'Transactions',
  MEMBERS:              'Membres',
  SUMMARY:              'Résumé Mensuel',
  HISTORY:              'Historique',
  SETTINGS:             'Paramètres',
  REMBOURSEMENTS:       'Remboursements',
  COURSES:              'Liste Courses',
  COURSES_SUGGESTIONS:  'Suggestions Courses'
};

const EXPENSE_TYPES = {
  COMMUNE:     'Commune',
  PERSONNELLE: 'Personnelle',
  AVANCE:      'Avance'
};

// ─── POINT D'ENTRÉE WEBAPP ──────────────────────────────────
function doGet(e) {
  // Requête API (utilisée par l'app mobile Flutter) : dès qu'un
  // paramètre "action" est présent dans l'URL, on route vers
  // handleApiGet_() (défini dans Api.gs) au lieu de servir la page
  // HTML. L'app PC ouvre le lien SANS paramètre "action", donc elle
  // continue de recevoir la page HTML exactement comme avant.
  if (e && e.parameter && e.parameter.action) {
    return handleApiGet_(e);
  }

  return HtmlService.createTemplateFromFile('index')
    .evaluate()
    .setTitle('💰 Family Budget Manager')
    .setFaviconUrl('https://www.gstatic.com/images/icons/material/system/1x/account_balance_wallet_black_48dp.png')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// ─── INCLUSION DE FICHIERS HTML ─────────────────────────────
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

// ─── INITIALISATION DE LA SPREADSHEET ──────────────────────
function initializeSpreadsheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  
  // Créer les feuilles si elles n'existent pas
  Object.values(SHEET_NAMES).forEach(name => {
    if (!ss.getSheetByName(name)) {
      ss.insertSheet(name);
    }
  });
  
  setupTransactionsSheet(ss);
  setupMembersSheet(ss);
  setupSummarySheet(ss);
  setupHistorySheet(ss);
  setupSettingsSheet(ss);
  setupRemboursementsSheet(ss);
  setupCoursesSheet(ss);
  setupCoursesSuggestionsSheet(ss);
  ensureCoursesSettingsDefaults();
  
  return { success: true, message: 'Spreadsheet initialisée avec succès' };
}

function setupTransactionsSheet(ss) {
  const sheet = ss.getSheetByName(SHEET_NAMES.TRANSACTIONS);
  if (sheet.getLastRow() === 0) {
    const headers = ['ID', 'Date', 'Catégorie', 'Description', 'Montant', 'Payé Par', 'Pour Qui', 'Type', 'Mois', 'Année', 'Timestamp'];
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#1a1a2e').setFontColor('#ffffff');
    sheet.setFrozenRows(1);
    sheet.setColumnWidth(1, 80);
    sheet.setColumnWidth(4, 200);
  }
}

function setupMembersSheet(ss) {
  const sheet = ss.getSheetByName(SHEET_NAMES.MEMBERS);
  if (sheet.getLastRow() === 0) {
    const headers = ['ID', 'Nom', 'Salaire', 'Couleur', 'Actif', 'Date Ajout'];
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#1a1a2e').setFontColor('#ffffff');
    sheet.setFrozenRows(1);
    
    // Membres exemples
    const sampleMembers = [
      [generateId(), 'Marie', 3200, '#e91e8c', true, new Date().toISOString()],
      [generateId(), 'Julien', 2500, '#00b4d8', true, new Date().toISOString()]
    ];
    sampleMembers.forEach(m => sheet.appendRow(m));
  }
}

function setupSummarySheet(ss) {
  const sheet = ss.getSheetByName(SHEET_NAMES.SUMMARY);
  if (sheet.getLastRow() === 0) {
    const headers = ['Mois','Année','Total Dépenses','Communes','Personnelles','Avances','Nb Membres','Nb Dettes','Généré Le'];
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#1a1a2e').setFontColor('#ffffff');
    sheet.setFrozenRows(1);
  }
}

function setupHistorySheet(ss) {
  const sheet = ss.getSheetByName(SHEET_NAMES.HISTORY);
  if (sheet.getLastRow() === 0) {
    const headers = ['Période','Membre/Type','Salaire','Total Payé / Montant','Part Communes','Avances Faites / Débiteur','Avances Reçues / Créditeur','Solde / Raison','Généré Le'];
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#1a1a2e').setFontColor('#ffffff');
    sheet.setFrozenRows(1);
  }
}

function setupSettingsSheet(ss) {
  const sheet = ss.getSheetByName(SHEET_NAMES.SETTINGS);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['Clé', 'Valeur']);
    sheet.appendRow(['app_name', 'Family Budget Manager']);
    sheet.appendRow(['currency', 'EUR']);
    sheet.appendRow(['currency_symbol', '€']);
    sheet.appendRow(['categories', 'Alimentation,Transport,Logement,Santé,Loisirs,Vêtements,Éducation,Épargne,Autres']);
  }
}

// ─── UTILITAIRES ────────────────────────────────────────────
function generateId() {
  return Utilities.getUuid().split('-')[0].toUpperCase();
}

function getSettings() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.SETTINGS);
  const data = sheet.getDataRange().getValues();
  const settings = {};
  data.slice(1).forEach(row => {
    if (row[0]) settings[row[0]] = row[1];
  });
  return settings;
}

function getCurrentMonthYear() {
  const now = new Date();
  return {
    month: now.getMonth() + 1,
    year: now.getFullYear(),
    label: Utilities.formatDate(now, Session.getScriptTimeZone(), 'MMMM yyyy')
  };
}

// ─── API PRINCIPALE ─────────────────────────────────────────
// month et year sont optionnels : si absents, on utilise le mois courant
function getDashboardData(month, year) {
  try {
    const current = getCurrentMonthYear();
    const m = (month && !isNaN(month)) ? parseInt(month) : current.month;
    const y = (year  && !isNaN(year))  ? parseInt(year)  : current.year;

    // Chaque appel est isolé — une erreur partielle ne bloque pas tout
    let members = [];
    let allTransactions = [];
    let transactions = [];
    let calculations = { members: [], debts: [], summary: {} };
    let settings = {};
    let categories = [];
    let monthlyTrend = [];

    try { members = getMembers(); } catch(e) { Logger.log('getMembers error: ' + e.message); }
    try { allTransactions = getTransactions(); } catch(e) { Logger.log('getTransactions error: ' + e.message); }
    try { transactions = allTransactions.filter(t => Number(t.mois) === m && Number(t.annee) === y); } catch(e) {}
    try { calculations = calculateMonthlyBalance(m, y); } catch(e) { Logger.log('calculateMonthlyBalance error: ' + e.message); }
    try { settings = getSettings(); } catch(e) { Logger.log('getSettings error: ' + e.message); }
    try { categories = getCategoryStats(m, y); } catch(e) { Logger.log('getCategoryStats error: ' + e.message); }
    try { monthlyTrend = getMonthlyTrend(6); } catch(e) { Logger.log('getMonthlyTrend error: ' + e.message); }

    let history = [];
    try { const h = getHistory(); history = h.success ? h.data : []; } catch(e) { Logger.log('getHistory error: ' + e.message); }

    let courses = [];
    try { courses = getCourseItems(); } catch(e) { Logger.log('getCourseItems error: ' + e.message); }

    return {
      success: true,
      data: {
        members,
        allTransactions,
        transactions,
        calculations,
        settings,
        categories,
        monthlyTrend,
        history,
        courses,
        currentPeriod: { month: m, year: y }
      }
    };
  } catch (e) {
    Logger.log('getDashboardData fatal error: ' + e.message);
    return { success: false, error: e.message };
  }
}

// ─── FONCTION DE DIAGNOSTIC ──────────────────────────────────
// Exécute cette fonction dans Apps Script pour voir ce qui est chargé
function diagnosticTest() {
  const members = getMembers();
  const allTx   = getTransactions();
  const now     = getCurrentMonthYear();
  const txMonth = getTransactionsByMonth(now.month, now.year);

  Logger.log('=== DIAGNOSTIC ===');
  Logger.log('Membres chargés : ' + members.length);
  members.forEach(m => Logger.log('  → ' + m.nom + ' | salaire:' + m.salaire + ' | id:' + m.id));

  Logger.log('Total transactions : ' + allTx.length);
  allTx.slice(0,5).forEach(t => Logger.log(
    '  → ' + t.date + ' | mois:' + t.mois + ' | annee:' + t.annee + ' | ' + t.montant + '€ | type:' + t.type
  ));

  Logger.log('Transactions ' + now.month + '/' + now.year + ' : ' + txMonth.length);

  const result = getDashboardData();
  Logger.log('getDashboardData success: ' + result.success);
  if (!result.success) Logger.log('ERREUR: ' + result.error);
  else Logger.log('Transactions reçues: ' + result.data.transactions.length + ' | Membres: ' + result.data.members.length);
}
