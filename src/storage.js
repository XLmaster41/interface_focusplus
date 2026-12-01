// Leitura/escrita segura no localStorage (pode falhar em janela privada).
export function load(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key))
    return v ?? fallback
  } catch {
    return fallback
  }
}

export function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export const KEYS = {
  db: 'focusplus-db-v2', // todas as contas (usuários e responsáveis) deste navegador
  session: 'focusplus-session-v2', // chave da conta logada
}

export const LAST_ROLE_KEY = 'focusplus-last-role'

// A sessão (quem está logado) fica por ABA, assim dá para testar usuário e responsável em abas diferentes.
export function loadSession() {
  try { return JSON.parse(sessionStorage.getItem(KEYS.session)) } catch { return null }
}
export function saveSession(key) {
  try { key ? sessionStorage.setItem(KEYS.session, JSON.stringify(key)) : sessionStorage.removeItem(KEYS.session) } catch { /* ok */ }
}

// O navegador está deixando guardar dados? (falha em janela privada ou pré-visualizações isoladas)
export function storageWorks() {
  try { localStorage.setItem('focusplus-test', '1'); localStorage.removeItem('focusplus-test'); return true } catch { return false }
}
