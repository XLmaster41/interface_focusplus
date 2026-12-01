import { useEffect, useRef, useState } from 'react'
import { KEYS, LAST_ROLE_KEY, load, save, loadSession, saveSession } from './storage.js'
import { hashPass, checkPassword, isEmail, normCode } from './lib/auth.js'
import { createUser, createGuardian } from './lib/accounts.js'
import Login from './components/Login.jsx'
import UserApp from './UserApp.jsx'
import GuardianApp from './GuardianApp.jsx'

const ROLE_NAME = { usuario: 'usuário', responsavel: 'responsável' }

export default function App() {
  // O localStorage é a fonte da verdade (compartilhada entre abas). `mem` é reserva se o navegador bloquear o armazenamento.
  const mem = useRef(null)
  const readDb = () => {
    const v = load(KEYS.db, null)
    if (v && v.accounts) { mem.current = v; return v }
    return mem.current || { accounts: {} }
  }
  const [db, setDb] = useState(readDb)
  const [sessionKey, setSessionKey] = useState(loadSession)
  const [toast, setToast] = useState('')
  const toastTimer = useRef()

  const me = db.accounts[sessionKey] || null

  // Toda alteração parte do dado MAIS RECENTE do armazenamento (evita uma aba apagar o que a outra gravou).
  const commit = (fn) => {
    const next = fn(readDb())
    mem.current = next
    save(KEYS.db, next)
    setDb(next)
  }
  const updateAcc = (key, fn) => commit((d) => (d.accounts[key] ? { ...d, accounts: { ...d.accounts, [key]: fn(d.accounts[key]) } } : d))
  const updateMe = (fn) => updateAcc(sessionKey, fn)

  // Outra aba alterou os dados? Atualiza esta tela na hora.
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key !== KEYS.db || !e.newValue) return
      try { const v = JSON.parse(e.newValue); mem.current = v; setDb(v) } catch { /* ignora */ }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  useEffect(() => { saveSession(me ? sessionKey : null) }, [sessionKey, me])
  useEffect(() => {
    document.body.classList.toggle('dark', me?.prefs.theme === 'dark')
    document.body.classList.toggle('large-text', me?.prefs.font === 'large')
  }, [me?.prefs.theme, me?.prefs.font])

  const notify = (msg) => {
    setToast(msg)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), 3200)
  }

  // ---- autenticação (protótipo: tudo local) ----
  const authenticate = ({ mode, role, username = '', email = '', pass = '', provider }) => {
    const fresh = readDb()
    const everyone = Object.values(fresh.accounts)
    const ofRole = everyone.filter((a) => a.role === role)
    const codes = everyone.map((a) => a.linkCode).filter(Boolean)
    const make = (extra) => (role === 'usuario' ? createUser({ ...extra, existingCodes: codes }) : createGuardian(extra))
    const enter = (acc) => {
      if (!fresh.accounts[acc.key]) commit((d) => ({ ...d, accounts: { ...d.accounts, [acc.key]: acc } }))
      save(LAST_ROLE_KEY, acc.role)
      setSessionKey(acc.key)
    }
    const matchId = (id) => (a) => a.username.toLowerCase() === id || (a.email && a.email.toLowerCase() === id)

    if (mode === 'social') {
      const name = username.trim() || `Visitante ${provider}`
      const found = ofRole.find((a) => a.provider === provider && a.username.toLowerCase() === name.toLowerCase())
      enter(found || make({ username: name, provider }))
      return { ok: true }
    }

    if (mode === 'entrar' || mode === 'redefinir') {
      const id = username.trim().toLowerCase()
      if (!id) return { error: 'Digite seu nome de usuário ou e-mail.' }
      if (!pass) return { error: mode === 'redefinir' ? 'Digite a nova senha.' : 'Digite sua senha.' }
      // Procura primeiro no tipo escolhido; se não achar, em qualquer tipo (evita "conta não encontrada" por engano no seletor).
      const acc = ofRole.find(matchId(id)) || everyone.find(matchId(id))
      if (!acc) return { error: 'Não encontramos essa conta neste navegador. Confira o nome/e-mail ou clique em “Criar conta”.' }

      if (mode === 'redefinir') {
        const st = checkPassword(pass, acc.username)
        if (!st.ok) return { error: 'A nova senha precisa ser forte. Complete todos os itens da lista.' }
        updateAcc(acc.key, (a) => ({ ...a, passHash: hashPass(pass) }))
        return { ok: true, reset: true }
      }

      if (!acc.passHash) return { error: `Essa conta foi criada com ${acc.provider || 'login social'}. Use o botão dessa opção, ou “Esqueci a senha” para definir uma senha.` }
      if (acc.passHash !== hashPass(pass) && acc.passHash !== hashPass(pass.trim())) return { error: 'Senha incorreta. Tente de novo ou use “Esqueci a senha”.' }
      enter(acc)
      if (acc.role !== role) notify(`Entramos na sua conta de ${ROLE_NAME[acc.role]}.`)
      return { ok: true }
    }

    // criar conta
    const name = username.trim()
    if (name.length < 2) return { error: 'Escolha um nome de usuário com pelo menos 2 letras.' }
    if (!isEmail(email.trim())) return { error: 'Digite um e-mail válido, por exemplo voce@exemplo.com.' }
    const strength = checkPassword(pass, name)
    if (!strength.ok) return { error: strength.obvious ? 'Essa senha é óbvia demais. Evite sequências comuns e seu próprio nome.' : 'Sua senha ainda não é forte. Complete todos os itens da lista.' }
    if (ofRole.some((a) => a.username.toLowerCase() === name.toLowerCase())) return { error: 'Esse nome de usuário já está em uso. Se for você, clique em “Entrar”.' }
    if (ofRole.some((a) => a.email && a.email.toLowerCase() === email.trim().toLowerCase())) return { error: 'Já existe uma conta com esse e-mail. Clique em “Entrar”.' }
    enter(make({ username: name, email: email.trim(), passHash: hashPass(pass) }))
    return { ok: true }
  }

  const logout = () => setSessionKey(null)

  // ---- vínculo responsável ↔ usuário por código ----
  const linkByCode = (guardianKey, raw) => {
    const fresh = readDb() // sempre o dado mais novo, mesmo que o usuário tenha criado a conta em outra aba
    const code = normCode(raw)
    if (!code) return { error: 'Digite o código do usuário.' }
    const u = Object.values(fresh.accounts).find((a) => a.role === 'usuario' && normCode(a.linkCode) === code)
    if (!u) return { error: 'Código não encontrado neste navegador. Confira as letras (formato FP-XXXXX) e lembre: usuário e responsável precisam usar o mesmo navegador.' }
    const g = fresh.accounts[guardianKey]
    if (!g) return { error: 'Sua sessão expirou. Entre de novo.' }
    if (g.linked.includes(u.key)) return { error: 'Você já está vinculado(a) a este usuário.' }
    commit((d) => ({
      ...d,
      accounts: {
        ...d.accounts,
        [u.key]: { ...d.accounts[u.key], guardians: [...d.accounts[u.key].guardians, guardianKey] },
        [guardianKey]: { ...d.accounts[guardianKey], linked: [...d.accounts[guardianKey].linked, u.key] },
      },
    }))
    return { ok: true, name: u.profile.fullName || u.username }
  }
  const unlink = (guardianKey, userKey) => {
    if (!confirm('Desvincular este usuário? Você deixará de acompanhar o progresso dele.')) return
    commit((d) => ({
      ...d,
      accounts: {
        ...d.accounts,
        [userKey]: { ...d.accounts[userKey], guardians: d.accounts[userKey].guardians.filter((k) => k !== guardianKey) },
        [guardianKey]: { ...d.accounts[guardianKey], linked: d.accounts[guardianKey].linked.filter((k) => k !== userKey) },
      },
    }))
    notify('Usuário desvinculado.')
  }

  const api = { updateMe, updateAcc, notify, logout, linkByCode, unlink }
  return (
    <>
      {!me && <Login onAuth={authenticate} />}
      {me && me.role === 'usuario' && <UserApp key={me.key} me={me} db={db} api={api} />}
      {me && me.role === 'responsavel' && <GuardianApp key={me.key} me={me} db={db} api={api} />}
      <div id="announce" role="status" aria-live="polite" style={{ display: toast ? 'block' : 'none' }}>{toast}</div>
    </>
  )
}
