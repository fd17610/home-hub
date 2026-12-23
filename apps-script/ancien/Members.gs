/**
 * ============================================================
 * MEMBERS.gs — Gestion des membres de la famille
 * ============================================================
 */

// ─── LECTURE DES MEMBRES ────────────────────────────────────
function getMembers() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_NAMES.MEMBERS);
  const data = sheet.getDataRange().getValues();
  
  if (data.length <= 1) return [];
  
  return data.slice(1)
    .filter(row => row[0]) // filtrer les lignes vides
    .map(row => ({
      id:        row[0],
      nom:       row[1],
      salaire:   parseFloat(row[2]) || 0,
      couleur:   row[3] || '#888888',
      actif:     row[4] === true || row[4] === 'TRUE',
      dateAjout: row[5]
    }))
    .filter(m => m.actif);
}

function getMemberById(id) {
  const members = getMembers();
  return members.find(m => m.id === id) || null;
}

// ─── AJOUT D'UN MEMBRE ──────────────────────────────────────
function addMember(data) {
  try {
    const { nom, salaire, couleur } = data;
    
    // Validation
    if (!nom || !nom.trim()) throw new Error('Le nom est requis');
    if (!salaire || salaire <= 0) throw new Error('Le salaire doit être positif');
    
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_NAMES.MEMBERS);
    
    // Vérifier unicité du nom
    const existing = getMembers();
    if (existing.some(m => m.nom.toLowerCase() === nom.trim().toLowerCase())) {
      throw new Error(`Le membre "${nom}" existe déjà`);
    }
    
    const newMember = [
      generateId(),
      nom.trim(),
      parseFloat(salaire),
      couleur || generateRandomColor(),
      true,
      new Date().toISOString()
    ];
    
    sheet.appendRow(newMember);
    
    return { success: true, message: `Membre "${nom}" ajouté avec succès`, member: {
      id: newMember[0], nom: newMember[1], salaire: newMember[2],
      couleur: newMember[3], actif: true
    }};
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// ─── MISE À JOUR D'UN MEMBRE ────────────────────────────────
function updateMember(data) {
  try {
    const { id, nom, salaire, couleur } = data;
    
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_NAMES.MEMBERS);
    const rows = sheet.getDataRange().getValues();
    
    let rowIndex = -1;
    for (let i = 1; i < rows.length; i++) {
      if (rows[i][0] === id) { rowIndex = i + 1; break; }
    }
    
    if (rowIndex === -1) throw new Error('Membre introuvable');
    
    if (nom)    sheet.getRange(rowIndex, 2).setValue(nom.trim());
    if (salaire) sheet.getRange(rowIndex, 3).setValue(parseFloat(salaire));
    if (couleur) sheet.getRange(rowIndex, 4).setValue(couleur);
    
    return { success: true, message: 'Membre mis à jour' };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// ─── DÉSACTIVATION D'UN MEMBRE ──────────────────────────────
function deactivateMember(id) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_NAMES.MEMBERS);
    const rows = sheet.getDataRange().getValues();
    
    for (let i = 1; i < rows.length; i++) {
      if (rows[i][0] === id) {
        sheet.getRange(i + 1, 5).setValue(false);
        return { success: true, message: 'Membre désactivé' };
      }
    }
    throw new Error('Membre introuvable');
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// ─── UTILITAIRE COULEUR ─────────────────────────────────────
function generateRandomColor() {
  const colors = ['#e91e8c', '#00b4d8', '#f4a261', '#2a9d8f', '#e76f51', '#457b9d', '#a8dadc'];
  return colors[Math.floor(Math.random() * colors.length)];
}