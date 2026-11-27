// Compte pas encore valide par le pasteur (ou refuse) : le serveur refuse tout sauf l'ecran d'attente. L'application
// n'envoie donc ni pouls, ni lecture de l'accueil, ni lecture automatique des notifications (refus inutiles, releves
// en production). Retenu sur l'appareil pour l'ouverture suivante (avant meme la lecture du compte).
const KEY = 'evh_account_waiting'

let waiting = (() => { try { return localStorage.getItem(KEY) === '1' } catch { return false } })()

/** Le compte est-il ouvert (valide par le pasteur) ? */
export function accountOpen(): boolean {
  return !waiting
}

export function setAccountWaiting(value: boolean) {
  waiting = value
  try {
    if (value) localStorage.setItem(KEY, '1')
    else localStorage.removeItem(KEY)
  } catch { /* stockage indisponible */ }
}
