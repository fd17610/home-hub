/**
 * ============================================================
 * EXPENSES.gs — Gestion des transactions / dépenses
 * ============================================================
 */

// ─── LECTURE DES TRANSACTIONS ───────────────────────────────
function getTransactions() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.TRANSACTIONS);
  const data = sheet.getDataRange().getValues();

  if (data.length <= 1) return [];

  return data.slice(1)
    .filter(row => row[0])
    .map(row => {
      // Sheets stocke les dates comme objets Date — on normalise en YYYY-MM-DD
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

      // mois/annee : recalculés depuis la date si colonnes manquantes ou NaN
      let mois  = parseInt(row[8]);
      let annee = parseInt(row[9]);
      if (!mois || !annee || isNaN(mois) || isNaN(annee)) {
        const parsed = new Date(dateStr);
        mois  = parsed.getMonth() + 1;
        annee = parsed.getFullYear();
      }

      return {
        id:          String(row[0]),
        date:        dateStr,
        categorie:   String(row[2] || ''),
        description: String(row[3] || ''),
        montant:     parseFloat(row[4]) || 0,
        payePar:     String(row[5] || ''),
        pourQui:     String(row[6] || ''),
        type:        String(row[7] || ''),
        mois:        mois,
        annee:       annee,
        timestamp:   String(row[10] || '')
      };
    })
    .filter(t => t.mois && t.annee && !isNaN(t.mois) && !isNaN(t.annee))
    .sort((a, b) => new Date(b.date) - new Date(a.date));
}

function getTransactionsByMonth(month, year) {
  return getTransactions().filter(t => t.mois === month && t.annee === year);
}

function getTransactionsByMember(memberId) {
  return getTransactions().filter(t => t.payePar === memberId || t.pourQui === memberId);
}

// ─── AJOUT D'UNE DÉPENSE ────────────────────────────────────
function addExpense(data) {
  try {
    const { date, categorie, description, montant, payePar, pourQui, type } = data;
    
    // Validation
    if (!date)        throw new Error('La date est requise');
    if (!categorie)   throw new Error('La catégorie est requise');
    if (!montant || parseFloat(montant) <= 0) throw new Error('Le montant doit être positif');
    if (!payePar)     throw new Error('Veuillez indiquer qui a payé');
    if (!type)        throw new Error('Le type de dépense est requis');
    if (type === EXPENSE_TYPES.AVANCE && !pourQui) throw new Error('Veuillez indiquer pour qui est l\'avance');
    
    const expenseDate = new Date(date);
    const month = expenseDate.getMonth() + 1;
    const year  = expenseDate.getFullYear();
    
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_NAMES.TRANSACTIONS);
    
    const newRow = [
      generateId(),
      date,
      categorie,
      description || '',
      parseFloat(montant),
      payePar,
      pourQui || (type === EXPENSE_TYPES.COMMUNE ? 'TOUS' : payePar),
      type,
      month,
      year,
      new Date().toISOString()
    ];
    
    sheet.appendRow(newRow);
    
    return { success: true, message: 'Dépense ajoutée avec succès', expense: {
      id: newRow[0], date, categorie, description, montant: parseFloat(montant),
      payePar, pourQui: newRow[6], type, mois: month, annee: year
    }};
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// ─── MISE À JOUR D'UNE DÉPENSE ──────────────────────────────
function updateExpense(data) {
  try {
    const { id, date, categorie, description, montant, payePar, pourQui, type } = data;
    
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_NAMES.TRANSACTIONS);
    const rows = sheet.getDataRange().getValues();
    
    let rowIndex = -1;
    for (let i = 1; i < rows.length; i++) {
      if (rows[i][0] === id) { rowIndex = i + 1; break; }
    }
    
    if (rowIndex === -1) throw new Error('Dépense introuvable');
    
    const expenseDate = new Date(date);
    const month = expenseDate.getMonth() + 1;
    const year  = expenseDate.getFullYear();
    
    const updatedRow = [
      id, date, categorie, description || '',
      parseFloat(montant), payePar,
      pourQui || (type === EXPENSE_TYPES.COMMUNE ? 'TOUS' : payePar),
      type, month, year, new Date().toISOString()
    ];
    
    sheet.getRange(rowIndex, 1, 1, updatedRow.length).setValues([updatedRow]);
    
    return { success: true, message: 'Dépense mise à jour' };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// ─── SUPPRESSION D'UNE DÉPENSE ──────────────────────────────
function deleteExpense(id) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_NAMES.TRANSACTIONS);
    const rows = sheet.getDataRange().getValues();
    const idStr = String(id).trim(); // normalise en String pour comparaison fiable
    
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][0]).trim() === idStr) {
        sheet.deleteRow(i + 1);
        return { success: true, message: 'Dépense supprimée' };
      }
    }
    // Si introuvable, on renvoie quand même success:true
    // (la suppression locale a déjà eu lieu côté client)
    return { success: true, message: 'Dépense déjà supprimée ou introuvable' };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// ─── STATISTIQUES PAR CATÉGORIE ─────────────────────────────
function getCategoryStats(month, year) {
  const transactions = getTransactionsByMonth(month, year);
  const stats = {};
  
  transactions.forEach(t => {
    if (!stats[t.categorie]) stats[t.categorie] = 0;
    stats[t.categorie] += t.montant;
  });
  
  return Object.entries(stats)
    .map(([categorie, total]) => ({ categorie, total }))
    .sort((a, b) => b.total - a.total);
}

// ─── TENDANCE MENSUELLE ─────────────────────────────────────
function getMonthlyTrend(nbMonths) {
  try {
    const allTransactions = getTransactions();
    const now = new Date();
    const trend = [];
    const MONTHS_FR = ['Jan','Fév','Mar','Avr','Mai','Jun','Jul','Aoû','Sep','Oct','Nov','Déc'];

    for (let i = nbMonths - 1; i >= 0; i--) {
      const date  = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const month = date.getMonth() + 1;
      const year  = date.getFullYear();
      const label = MONTHS_FR[date.getMonth()] + ' ' + String(year).slice(2);

      // Normaliser en Number pour comparaison fiable
      const monthTxs = allTransactions.filter(t => Number(t.mois) === month && Number(t.annee) === year);
      const total    = Math.round(monthTxs.reduce((s, t) => s + (parseFloat(t.montant) || 0), 0) * 100) / 100;
      const communes = Math.round(monthTxs.filter(t => t.type === EXPENSE_TYPES.COMMUNE).reduce((s, t) => s + (parseFloat(t.montant) || 0), 0) * 100) / 100;

      trend.push({ label, month, year, total, communes });
    }
    return trend;
  } catch(e) {
    Logger.log('getMonthlyTrend error: ' + e.message);
    return [];
  }
}

// ─── RECHERCHE ──────────────────────────────────────────────
function searchExpenses(query, month, year) {
  let transactions = month && year
    ? getTransactionsByMonth(month, year)
    : getTransactions();
  
  if (query) {
    const q = query.toLowerCase();
    transactions = transactions.filter(t =>
      t.description.toLowerCase().includes(q) ||
      t.categorie.toLowerCase().includes(q)
    );
  }
  
  return { success: true, data: transactions };
}