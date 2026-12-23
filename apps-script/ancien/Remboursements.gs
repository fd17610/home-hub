/**
 * ============================================================
 * REMBOURSEMENTS.gs — Suivi des remboursements entre membres
 * ============================================================
 * Nouveau fichier à ajouter à ton projet Apps Script.
 * Ne modifie aucune fonction existante — s'ajoute simplement.
 *
 * Chaque ligne représente un vrai paiement fait entre les deux
 * membres pour rééquilibrer une dette calculée (ex: "Julien a
 * remboursé 93€ à Marie� le 14/06"). Les dettes affichées dans le
 * dashboard et l'historique sont automatiquement diminuées de ces
 * montants — un mois entièrement remboursé finit par afficher 0€.
 * ============================================================
 */

// ─── INITIALISATION DE LA FEUILLE ────────────────────────────
function setupRemboursementsSheet(ss) {
  const sheet = ss.getSheetByName(SHEET_NAMES.REMBOURSEMENTS);
  if (sheet.getLastRow() === 0) {
    const headers = ['ID', 'Date', 'Débiteur', 'Créditeur', 'Montant', 'Mois', 'Année', 'Note', 'Timestamp'];
    sheet.appendRow(headers);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#1a1a2e').setFontColor('#ffffff');
    sheet.setFrozenRows(1);
  }
}

// ─── AJOUT D'UN REMBOURSEMENT ────────────────────────────────
// data = { debiteurNom, crediteurNom, montant, date (yyyy-mm-dd), note }
// "débiteur" = celui qui rembourse (celui qui devait de l'argent)
// "créditeur" = celui qui reçoit (celui qui devait recevoir de l'argent)
function addRemboursement(data) {
  try {
    const { debiteurNom, crediteurNom, montant, date, note } = data;

    if (!debiteurNom) throw new Error('Le débiteur (qui rembourse) est requis');
    if (!crediteurNom) throw new Error('Le créditeur (qui reçoit) est requis');
    if (!montant || parseFloat(montant) <= 0) throw new Error('Le montant doit être positif');
    if (debiteurNom === crediteurNom) throw new Error('Le débiteur et le créditeur doivent être différents');

    const d = date ? new Date(date) : new Date();
    const mois = d.getMonth() + 1;
    const annee = d.getFullYear();
    const dateStr = date || Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd');

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_NAMES.REMBOURSEMENTS);

    const newRow = [
      generateId(),
      dateStr,
      debiteurNom,
      crediteurNom,
      parseFloat(montant),
      mois,
      annee,
      note || '',
      new Date().toISOString()
    ];
    sheet.appendRow(newRow);

    return {
      success: true,
      message: `Remboursement de ${montant}€ enregistré (${debiteurNom} → ${crediteurNom})`,
      remboursement: {
        id: newRow[0], date: dateStr, debiteurNom, crediteurNom,
        montant: parseFloat(montant), mois, annee, note: note || ''
      }
    };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// ─── SUPPRESSION D'UN REMBOURSEMENT (erreur de saisie) ───────
function deleteRemboursement(id) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_NAMES.REMBOURSEMENTS);
    const rows = sheet.getDataRange().getValues();
    const idStr = String(id).trim();

    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]).trim() === idStr) {
        sheet.deleteRow(i + 1);
        return { success: true, message: 'Remboursement supprimé' };
      }
    }
    return { success: true, message: 'Remboursement déjà supprimé ou introuvable' };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// ─── LECTURE ──────────────────────────────────────────────────
function getRemboursements() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.REMBOURSEMENTS);
  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];

  return data.slice(1)
    .filter(row => row[0])
    .map(row => {
      let dateObj = row[1];
      let dateStr;
      if (dateObj instanceof Date) {
        const y = dateObj.getFullYear();
        const m = String(dateObj.getMonth() + 1).padStart(2, '0');
        const d = String(dateObj.getDate()).padStart(2, '0');
        dateStr = y + '-' + m + '-' + d;
      } else {
        dateStr = String(dateObj || '');
      }
      return {
        id: String(row[0]),
        date: dateStr,
        debiteurNom: String(row[2] || ''),
        crediteurNom: String(row[3] || ''),
        montant: parseFloat(row[4]) || 0,
        mois: parseInt(row[5]) || 0,
        annee: parseInt(row[6]) || 0,
        note: String(row[7] || ''),
        timestamp: String(row[8] || '')
      };
    })
    .sort((a, b) => new Date(b.date) - new Date(a.date));
}

function getRemboursementsByPeriod(mois, annee) {
  return getRemboursements().filter(r => r.mois === mois && r.annee === annee);
}

/**
 * Soustrait les remboursements déjà effectués d'une liste de dettes
 * calculées (format { debiteurNom, crediteurNom, montant, raison }).
 * Si un remboursement dépasse la dette calculée pour cette paire,
 * l'excédent est appliqué à la dette inverse (cas où quelqu'un a
 * remboursé plus que ce qui était dû ce mois-là).
 * Les dettes qui retombent à 0 (ou presque, tolérance 1 centime)
 * disparaissent de la liste retournée.
 */
function netDebtsWithRemboursements(debts, mois, annee) {
  const remboursements = getRemboursementsByPeriod(mois, annee);
  if (!remboursements.length) return debts;

  const result = debts.map(function (d) { return Object.assign({}, d); });

  remboursements.forEach(function (r) {
    let restant = r.montant;

    // 1. On applique d'abord à la dette exacte (même sens).
    const direct = result.find(function (d) {
      return d.debiteurNom === r.debiteurNom && d.crediteurNom === r.crediteurNom && d.montant > 0.01;
    });
    if (direct) {
      const applique = Math.min(direct.montant, restant);
      direct.montant = Math.round((direct.montant - applique) * 100) / 100;
      restant = Math.round((restant - applique) * 100) / 100;
    }

    // 2. S'il reste un excédent, on l'applique en sens inverse
    //    (remboursement supérieur à la dette du mois).
    if (restant > 0.01) {
      let inverse = result.find(function (d) {
        return d.debiteurNom === r.crediteurNom && d.crediteurNom === r.debiteurNom;
      });
      if (inverse) {
        inverse.montant = Math.round((inverse.montant + restant) * 100) / 100;
      } else {
        result.push({
          debiteurId: r.crediteurNom,
          debiteurNom: r.crediteurNom,
          crediteurId: r.debiteurNom,
          crediteurNom: r.debiteurNom,
          montant: restant,
          raison: 'Remboursement excédentaire',
          type: 'remboursement_excedent'
        });
      }
    }
  });

  return result.filter(function (d) { return d.montant > 0.01; });
}
