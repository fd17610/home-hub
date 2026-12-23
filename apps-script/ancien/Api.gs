/**
 * ============================================================
 * API.gs — Point d'entrée HTTP pour l'application mobile Flutter
 * ============================================================
 * Ce fichier est un AJOUT à ton projet Apps Script. Il ne modifie
 * aucune fonction de Members.gs / Expenses.gs / Calculations.gs /
 * Remboursements.gs / Courses.gs — il les appelle simplement.
 *
 * Rappel : ton doGet() dans Code.gs doit contenir ce routage tout
 * en haut (déjà fait si tu as suivi les étapes précédentes) :
 *
 *   function doGet(e) {
 *     if (e && e.parameter && e.parameter.action) {
 *       return handleApiGet_(e);
 *     }
 *     return HtmlService.createTemplateFromFile('index')...
 *   }
 * ============================================================ */

// ⚠️ Doit être identique à apiKey dans lib/core/app_config.dart
// côté Flutter.
const API_KEY = 'REMPLACER_PAR_LA_CLE'; // retirée du dépôt

// ─── VÉRIFICATION DE LA CLÉ ──────────────────────────────────
function checkApiKey_(key) {
  return !!key && key === API_KEY;
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ─── ROUTAGE GET (lectures) ──────────────────────────────────
// Appelé depuis doGet() de Code.gs UNIQUEMENT quand un paramètre
// "action" est présent dans l'URL. Sinon, Code.gs sert la page
// HTML normale de l'app PC, exactement comme aujourd'hui.
function handleApiGet_(e) {
  const p = e.parameter || {};

  if (!checkApiKey_(p.key)) {
    return jsonResponse_({ success: false, error: 'Clé API invalide' });
  }

  try {
    switch (p.action) {
      case 'ping':
        return jsonResponse_({ success: true, message: 'pong' });

      case 'dashboard':
        return jsonResponse_(getDashboardData(p.month, p.year));

      case 'members':
        return jsonResponse_({ success: true, data: getMembers() });

      case 'categories': {
        const settings = getSettings();
        const cats = (settings.categories || '')
          .split(',')
          .map(function (c) { return c.trim(); })
          .filter(Boolean);
        return jsonResponse_({ success: true, data: cats });
      }

      case 'transactions':
        if (p.month && p.year) {
          return jsonResponse_({
            success: true,
            data: getTransactionsByMonth(parseInt(p.month), parseInt(p.year))
          });
        }
        return jsonResponse_({ success: true, data: getTransactions() });

      case 'search':
        return jsonResponse_(searchExpenses(
          p.query || '',
          p.month ? parseInt(p.month) : null,
          p.year ? parseInt(p.year) : null
        ));

      case 'history':
        return jsonResponse_(getHistory());

      case 'remboursements':
        return jsonResponse_({
          success: true,
          data: (p.month && p.year)
            ? getRemboursementsByPeriod(parseInt(p.month), parseInt(p.year))
            : getRemboursements()
        });

      case 'courses':
        return jsonResponse_({ success: true, data: getCourseItems() });

      case 'courseSettings':
        return jsonResponse_(getCourseSettings());

      case 'courseSuggestions':
        return jsonResponse_(getCourseSuggestions(p.query || ''));

      default:
        return jsonResponse_({ success: false, error: 'Action GET inconnue : ' + p.action });
    }
  } catch (err) {
    return jsonResponse_({ success: false, error: err.message });
  }
}

// ─── ROUTAGE POST (écritures) ────────────────────────────────
function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    const key = body.key;
    const action = body.action;
    const data = body.data || {};

    if (!checkApiKey_(key)) {
      return jsonResponse_({ success: false, error: 'Clé API invalide' });
    }

    switch (action) {
      case 'addExpense':
        return jsonResponse_(addExpense(data));

      case 'updateExpense':
        return jsonResponse_(updateExpense(data));

      case 'deleteExpense':
        return jsonResponse_(deleteExpense(data.id));

      case 'addMember':
        return jsonResponse_(addMember(data));

      case 'updateMember':
        return jsonResponse_(updateMember(data));

      case 'deactivateMember':
        return jsonResponse_(deactivateMember(data.id));

      case 'generateMonthEndReport':
        return jsonResponse_(generateMonthEndReport(data.month, data.year));

      case 'addRemboursement':
        return jsonResponse_(addRemboursement(data));

      case 'deleteRemboursement':
        return jsonResponse_(deleteRemboursement(data.id));

      case 'addCourseItem':
        return jsonResponse_(addCourseItem(data));

      case 'toggleCourseItem':
        return jsonResponse_(toggleCourseItem(data.id));

      case 'deleteCourseItem':
        return jsonResponse_(deleteCourseItem(data.id));

      case 'clearCheckedItems':
        return jsonResponse_(clearCheckedItems(data.magasin));

      default:
        return jsonResponse_({ success: false, error: 'Action POST inconnue : ' + action });
    }
  } catch (err) {
    return jsonResponse_({ success: false, error: err.message });
  }
}
