/**
 * ============================================================
 * CALCULATIONS.gs — Calculs financiers & répartition
 * ============================================================
 */

// ─── CALCUL DE RÉPARTITION PROPORTIONNELLE ──────────────────
function calculateProportions(members) {
  const totalSalaire = members.reduce((sum, m) => sum + m.salaire, 0);
  
  return members.map(m => ({
    ...m,
    proportion: totalSalaire > 0 ? m.salaire / totalSalaire : 1 / members.length,
    pourcentage: totalSalaire > 0 ? (m.salaire / totalSalaire * 100).toFixed(1) : (100 / members.length).toFixed(1)
  }));
}

// ─── CALCUL DU BILAN MENSUEL ────────────────────────────────
function calculateMonthlyBalance(month, year) {
  const members     = getMembers();
  const transactions = getTransactionsByMonth(month, year);
  
  if (members.length === 0) return { members: [], debts: [], summary: {} };
  
  const membersWithProportions = calculateProportions(members);
  
  // ── 1. Initialiser les comptes ────────────────────────────
  const accounts = {};
  membersWithProportions.forEach(m => {
    accounts[String(m.id)] = {
      ...m,
      totalPaye:        0, // ce qu'ils ont réellement payé
      partCommune:      0, // leur part des dépenses communes
      partPersonnelle:  0, // leurs dépenses personnelles
      avancesData:      0, // avances faites pour d'autres
      avancesRecues:    0, // avances reçues d'autres
      solde:            0  // solde final
    };
  });
  
  // ── 2. Comptabiliser les transactions ─────────────────────
  let totalCommunes = 0;
  
  transactions.forEach(t => {
    // Forcer String pour que la clé corresponde toujours
    const payeur = accounts[String(t.payePar)];
    if (!payeur) return; // membre introuvable ou supprimé
    
    switch (t.type) {
      case EXPENSE_TYPES.COMMUNE:
        payeur.totalPaye += t.montant;
        totalCommunes += t.montant;
        break;
        
      case EXPENSE_TYPES.PERSONNELLE:
        payeur.totalPaye += t.montant;
        // Si pourQui === payePar : dépense pour soi-même, rien de plus
        // Si pourQui !== payePar : le payeur a avancé pour quelqu'un → crée une dette
        if (String(t.pourQui) !== String(t.payePar) && accounts[String(t.pourQui)]) {
          payeur.avancesData += t.montant;
          accounts[String(t.pourQui)].avancesRecues += t.montant;
        } else {
          payeur.partPersonnelle += t.montant;
        }
        break;
        
      case EXPENSE_TYPES.AVANCE:
        payeur.totalPaye += t.montant;
        payeur.avancesData += t.montant;
        const beneficiaire = accounts[String(t.pourQui)];
        if (beneficiaire) {
          beneficiaire.avancesRecues += t.montant;
        }
        break;
    }
  });
  
  // ── 3. Calculer les parts théoriques des communes ─────────
  membersWithProportions.forEach(m => {
    if (accounts[m.id]) {
      accounts[m.id].partCommune = totalCommunes * m.proportion;
    }
  });
  
  // ── 4. Calculer le solde de chacun ────────────────────────
  // Solde = ce qu'on a payé - ce qu'on doit (communes + avances reçues)
  // Positif = on doit recevoir de l'argent
  // Négatif = on doit payer de l'argent
  Object.values(accounts).forEach(acc => {
    acc.solde = acc.totalPaye - acc.partCommune - acc.avancesRecues;
  });
  
  // ── 5. Calculer les dettes entre membres ─────────────────
  const rawDebts = calculateDebts(accounts, transactions);
  const debts = netDebtsWithRemboursements(rawDebts, month, year);
  
  // ── 6. Résumé global ─────────────────────────────────────
  const summary = {
    totalDepenses:       transactions.reduce((s, t) => s + t.montant, 0),
    totalCommunes:       totalCommunes,
    totalPersonnelles:   transactions.filter(t => t.type === EXPENSE_TYPES.PERSONNELLE).reduce((s, t) => s + t.montant, 0),
    totalAvances:        transactions.filter(t => t.type === EXPENSE_TYPES.AVANCE).reduce((s, t) => s + t.montant, 0),
    nbTransactions:      transactions.length,
    totalSalaires:       members.reduce((s, m) => s + m.salaire, 0)
  };
  
  return {
    members: Object.values(accounts),
    debts,
    summary
  };
}

// ─── ALGORITHME DE CALCUL DES DETTES ────────────────────────
// Principe : on calcule UN solde global par personne qui intègre TOUT
//   + part des communes non payée
//   + avances reçues (doit rembourser)
//   - avances faites (doit recevoir)
// Puis on simplifie : qui doit combien à qui.
function calculateDebts(accounts, transactions) {

  // Solde net par personne (positif = doit recevoir, négatif = doit payer)
  // C'est exactement le champ .solde déjà calculé dans calculateMonthlyBalance :
  //   solde = totalPaye - partCommune - avancesRecues
  // Mais on doit aussi soustraire avancesData (argent sorti pour autrui qui ne revient pas via partCommune)
  // Formule complète :
  //   netBalance = totalPaye - partCommune - avancesRecues
  // Ce qui équivaut à : a payé (tout confondu) moins ce qu'il devait payer (communes)
  // moins ce qu'il a reçu des autres (avances reçues).
  // Les avancesData sont déjà dans totalPaye donc automatiquement intégrées.

  const balances = Object.values(accounts).map(acc => ({
    id:      String(acc.id),
    nom:     acc.nom,
    couleur: acc.couleur || '#888',
    // solde déjà calculé = totalPaye - partCommune - avancesRecues
    balance: Math.round(acc.solde * 100) / 100
  }));

  // Créditeurs (ont trop payé → doivent recevoir)
  const cred = balances.filter(b => b.balance >  0.01)
                       .sort((a, b) => b.balance - a.balance)
                       .map(b => Object.assign({}, b));
  // Débiteurs (n'ont pas assez payé → doivent rembourser)
  const debt = balances.filter(b => b.balance < -0.01)
                       .sort((a, b) => a.balance - b.balance)
                       .map(b => Object.assign({}, b));

  const debts = [];
  let ci = 0, di = 0, guard = 0;
  const MAX = (cred.length + debt.length + 1) * 20;

  while (ci < cred.length && di < debt.length && guard++ < MAX) {
    const amount = Math.min(cred[ci].balance, -debt[di].balance);
    if (amount > 0.01) {
      debts.push({
        debiteurId:   debt[di].id,
        debiteurNom:  debt[di].nom,
        crediteurId:  cred[ci].id,
        crediteurNom: cred[ci].nom,
        montant:      Math.round(amount * 100) / 100,
        raison:       buildDebtReason(debt[di].id, cred[ci].id, accounts, transactions),
        type:         'calcule'
      });
    }
    cred[ci].balance = Math.round((cred[ci].balance - amount) * 100) / 100;
    debt[di].balance = Math.round((debt[di].balance + amount) * 100) / 100;
    if (Math.abs(cred[ci].balance) < 0.01) ci++;
    if (Math.abs(debt[di].balance) < 0.01) di++;
  }

  return debts;
}

// Construit une explication lisible de la dette
function buildDebtReason(debiteurId, crediteurId, accounts, transactions) {
  const parts = [];
  const dAcc = accounts[debiteurId];
  const cAcc = accounts[crediteurId];
  if (!dAcc || !cAcc) return 'Rééquilibrage';

  // Avances directes entre ces deux personnes
  const avances = transactions.filter(t =>
    (t.type === EXPENSE_TYPES.AVANCE || t.type === EXPENSE_TYPES.PERSONNELLE) &&
    String(t.payePar) === crediteurId &&
    String(t.pourQui) === debiteurId
  );
  if (avances.length > 0) {
    const total = avances.reduce((s, t) => s + t.montant, 0);
    parts.push('Avances : ' + Math.round(total * 100) / 100 + ' €');
  }

  // Déséquilibre communes
  if (Math.abs(dAcc.partCommune - (dAcc.totalPaye - dAcc.avancesData)) > 0.01) {
    parts.push('Communes non réglées');
  }

  return parts.length > 0 ? parts.join(' + ') : 'Rééquilibrage global';
}

// ─── RAPPORT DE FIN DE MOIS ──────────────────────────────────
function generateMonthEndReport(month, year) {
  try {
    const m = parseInt(month);
    const y = parseInt(year);
    const balance  = calculateMonthlyBalance(m, y);
    const period   = y + '-' + String(m).padStart(2, '0');
    const genereLE = new Date().toISOString();
    const sym      = '€';

    const ss          = SpreadsheetApp.getActiveSpreadsheet();
    const historySheet = ss.getSheetByName(SHEET_NAMES.HISTORY);
    const summarySheet = ss.getSheetByName(SHEET_NAMES.SUMMARY);

    // ── Vérifier si ce mois est déjà clôturé ─────────────────
    const existingHistory = historySheet.getDataRange().getValues();
    const alreadyClosed = existingHistory.slice(1).some(row => String(row[0]) === period);
    if (alreadyClosed) {
      // Supprimer les anciennes lignes pour re-clôturer
      for (let i = existingHistory.length - 1; i >= 1; i--) {
        if (String(existingHistory[i][0]) === period) {
          historySheet.deleteRow(i + 1);
        }
      }
      // Même chose dans le résumé
      const existingSummary = summarySheet.getDataRange().getValues();
      for (let i = existingSummary.length - 1; i >= 1; i--) {
        if (parseInt(existingSummary[i][0]) === m && parseInt(existingSummary[i][1]) === y) {
          summarySheet.deleteRow(i + 1);
        }
      }
    }

    // ── Ligne par membre dans Historique ─────────────────────
    balance.members.forEach(mem => {
      historySheet.appendRow([
        period,                                          // A: Période
        mem.nom,                                         // B: Nom
        Math.round(mem.salaire * 100) / 100,             // C: Salaire du mois
        Math.round(mem.totalPaye * 100) / 100,           // D: Total payé
        Math.round(mem.partCommune * 100) / 100,         // E: Part communes
        Math.round(mem.avancesData * 100) / 100,         // F: Avances faites
        Math.round(mem.avancesRecues * 100) / 100,       // G: Avances reçues
        Math.round(mem.solde * 100) / 100,               // H: Solde final
        genereLE                                         // I: Date clôture
      ]);
    });

    // ── Dettes du mois dans Historique (lignes séparées type DETTE) ──
    balance.debts.forEach(d => {
      historySheet.appendRow([
        period,                    // A: Période
        'DETTE',                   // B: type spécial
        '',                        // C
        d.montant,                 // D: Montant
        '',                        // E
        d.debiteurNom,             // F: Débiteur
        d.crediteurNom,            // G: Créditeur
        d.raison,                  // H: Raison
        genereLE                   // I: Date
      ]);
    });

    // ── Résumé mensuel ────────────────────────────────────────
    summarySheet.appendRow([
      m, y,
      Math.round(balance.summary.totalDepenses * 100) / 100,
      Math.round(balance.summary.totalCommunes * 100) / 100,
      Math.round(balance.summary.totalPersonnelles * 100) / 100,
      Math.round(balance.summary.totalAvances * 100) / 100,
      balance.members.length,
      balance.debts.length,
      genereLE
    ]);

    return {
      success: true,
      message: 'Mois ' + period + ' clôturé avec succès',
      data: balance
    };
  } catch (e) {
    Logger.log('generateMonthEndReport error: ' + e.message + ' | ' + e.stack);
    return { success: false, error: e.message };
  }
}

// ─── LECTURE HISTORIQUE ──────────────────────────────────────
function getHistory() {
  try {
    const ss           = SpreadsheetApp.getActiveSpreadsheet();
    const historySheet = ss.getSheetByName(SHEET_NAMES.HISTORY);
    const summarySheet = ss.getSheetByName(SHEET_NAMES.SUMMARY);

    const histRows    = historySheet.getDataRange().getValues().slice(1).filter(r => r[0]);
    const summaryRows = summarySheet.getDataRange().getValues().slice(1).filter(r => r[0]);

    // Grouper par période
    const periods = {};

histRows.forEach(row => {
      // Sheets peut renvoyer la période comme objet Date — on normalise en "YYYY-MM"
      let rawPeriod = row[0];
      let period;
      if (rawPeriod instanceof Date) {
        const y = rawPeriod.getFullYear();
        const m = String(rawPeriod.getMonth() + 1).padStart(2, '0');
        period = y + '-' + m;
      } else {
        period = String(rawPeriod || '').substring(0, 7); // garder "2026-05"
      }
      if (!period || period.length < 7) return;
      if (!periods[period]) periods[period] = { period, members: [], debts: [] };
      if (row[1] === 'DETTE') {
        periods[period].debts.push({
          montant:      parseFloat(row[3]) || 0,
          debiteurNom:  String(row[5] || ''),
          crediteurNom: String(row[6] || ''),
          raison:       String(row[7] || '')
        });
      } else {
        periods[period].members.push({
          nom:          String(row[1] || ''),
          salaire:      parseFloat(row[2]) || 0,
          totalPaye:    parseFloat(row[3]) || 0,
          partCommune:  parseFloat(row[4]) || 0,
          avancesData:  parseFloat(row[5]) || 0,
          avancesRecues:parseFloat(row[6]) || 0,
          solde:        parseFloat(row[7]) || 0,
          genereLE:     String(row[8] || '')
        });
      }
    });

    // Nette les dettes archivées avec les remboursements enregistrés
    // pour cette période (un remboursement peut arriver après la
    // clôture du mois, donc on recalcule à l'affichage).
    Object.keys(periods).forEach(function (period) {
      const parts = period.split('-');
      const annee = parseInt(parts[0]);
      const mois = parseInt(parts[1]);
      if (mois && annee) {
        periods[period].debts = netDebtsWithRemboursements(periods[period].debts, mois, annee);
      }
    });

    // Enrichir avec les résumés
    summaryRows.forEach(row => {
      // Support ancien format (6 cols) ET nouveau format (9 cols)
      const mois   = parseInt(row[0]);
      const annee  = parseInt(row[1]);
      if (!mois || !annee || isNaN(mois) || isNaN(annee)) return;
      const period = annee + '-' + String(mois).padStart(2, '0');
      if (periods[period]) {
        periods[period].summary = {
          totalDepenses:    parseFloat(row[2]) || 0,
          totalCommunes:    parseFloat(row[3]) || 0,
          totalPersonnelles:parseFloat(row[4]) || 0,
          totalAvances:     parseFloat(row[5]) || 0,  // 0 si ancien format
          nbMembres:        parseInt(row[6])   || 0,
          nbDettes:         parseInt(row[7])   || 0,
          mois, annee
        };
      }
    });

    // Pour les périodes sans résumé, calculer depuis les membres
    Object.values(periods).forEach(p => {
      if (!p.summary && p.members.length > 0) {
        const parts = p.period.split('-');
        p.summary = {
          mois:              parseInt(parts[1]) || 0,
          annee:             parseInt(parts[0]) || 0,
          totalDepenses:     p.members.reduce((s,m) => s + m.totalPaye, 0),
          totalCommunes:     p.members.reduce((s,m) => s + m.partCommune, 0),
          totalPersonnelles: 0,
          totalAvances:      p.members.reduce((s,m) => s + m.avancesData, 0),
          nbMembres:         p.members.length,
          nbDettes:          p.debts.length
        };
      }
    });

    return {
      success: true,
      data: Object.values(periods).sort((a, b) => b.period.localeCompare(a.period))
    };
  } catch(e) {
    Logger.log('getHistory error: ' + e.message);
    return { success: false, error: e.message, data: [] };
  }
}

// ─── HISTORIQUE DES BILANS ───────────────────────────────────
function getMonthlySummaries() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.SUMMARY);
  const data = sheet.getDataRange().getValues();
  
  if (data.length <= 1) return [];
  
  return data.slice(1).map(row => ({
    mois:       parseInt(row[0]),
    annee:      parseInt(row[1]),
    total:      parseFloat(row[2]) || 0,
    communes:   parseFloat(row[3]) || 0,
    personnelles: parseFloat(row[4]) || 0,
    genereLE:   row[5]
  })).sort((a, b) => {
    if (a.annee !== b.annee) return b.annee - a.annee;
    return b.mois - a.mois;
  });
}