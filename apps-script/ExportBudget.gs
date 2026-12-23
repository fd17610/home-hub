/**
 * Export vers la nouvelle application.
 *
 * 1. Dans ton projet Apps Script : + > Script, nomme-le ExportBudget, colle ce fichier.
 * 2. Choisis la fonction exporterBudget et clique sur Exécuter.
 * 3. Le journal affiche le lien du fichier export-budget.json (dans ton Drive, privé).
 * 4. Télécharge-le, puis dans l'application : Réglages > Importer mes données.
 *
 * Ce script lit seulement : il ne modifie aucune feuille.
 */
function exporterBudget() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const lignes = function (nom) {
    const s = ss.getSheetByName(nom);
    return s ? s.getDataRange().getValues().slice(1).filter(function (r) { return r[0]; }) : [];
  };
  const periode = function (v) {
    return v instanceof Date
      ? Utilities.formatDate(v, ss.getSpreadsheetTimeZone(), 'yyyy-MM')
      : String(v).substring(0, 7);
  };

  const data = {
    version: 1,
    members: lignes(SHEET_NAMES.MEMBERS).map(function (r) {
      return { id: String(r[0]), nom: String(r[1]), salaire: Number(r[2]) || 0, couleur: String(r[3] || ''),
               actif: r[4] === true || r[4] === 'TRUE' };
    }),
    transactions: getTransactions(),
    remboursements: getRemboursements(),
    courses: getCourseItems(),
    suggestions: lignes(SHEET_NAMES.COURSES_SUGGESTIONS).map(function (r) {
      return { item: String(r[0]), categorie: String(r[1] || 'Autres'), magasin: String(r[2] || 'Tous'),
               nombreAchats: Number(r[3]) || 0 };
    }),
    historique: lignes(SHEET_NAMES.HISTORY)
      .filter(function (r) { return r[1] !== 'DETTE'; })
      .map(function (r) { return { period: periode(r[0]), nom: String(r[1]), salaire: Number(r[2]) || 0 }; }),
    settings: getSettings()
  };

  const f = DriveApp.createFile('export-budget.json', JSON.stringify(data), 'application/json');
  Logger.log('Export prêt : ' + data.transactions.length + ' dépenses. ' + f.getUrl());
}
