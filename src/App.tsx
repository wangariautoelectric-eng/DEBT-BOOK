import { useEffect, useMemo, useState } from 'react'
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import { jsPDF } from 'jspdf'
import {
  ArrowDownLeft, ArrowUpRight, Plus, Search, LogOut, FileDown, X,
  Clock3, Wallet, Users, RefreshCw, DollarSign, Sun, Moon, Pencil, Trash2, ArrowLeft, Store
} from 'lucide-react'

type Party = { id:string; owner_id:string; name:string; phone:string|null; direction:'owed_to_me'|'i_owe'; notes:string|null; created_at:string }
type Tx = { id:string; party_id:string; owner_id:string; kind:'debt'|'payment'; amount:number; description:string; occurred_at:string; created_at:string }

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
const supabase: SupabaseClient | null = url && key ? createClient(url,key) : null
const money = (n:number) => new Intl.NumberFormat('en-KE',{style:'currency',currency:'KES',maximumFractionDigits:2}).format(n)
const dateTime = (s:string) => new Intl.DateTimeFormat('en-KE',{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Nairobi'}).format(new Date(s))

function toLocalInputValue(iso?: string): string {
  const d = iso ? new Date(iso) : new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export default function App(){
  const [theme, setTheme] = useState<'light'|'dark'>(() => {
    const saved = localStorage.getItem('debtbook-theme')
    return saved === 'dark' ? 'dark' : 'light'
  })
  const [showCleared, setShowCleared] = useState<boolean>(() => {
    const saved = localStorage.getItem('debtbook-show-cleared')
    return saved !== 'false'
  })
  const [shopName, setShopName] = useState<string>(() => {
    return localStorage.getItem('debtbook-shop-name') || 'My Shop'
  })
  const [shopDraft, setShopDraft] = useState<string>(() => {
    return localStorage.getItem('debtbook-shop-name') || 'My Shop'
  })

  const [user,setUser]=useState<User|null>(null), [sessionReady,setSessionReady]=useState(false)
  const [parties,setParties]=useState<Party[]>([]), [txs,setTxs]=useState<Tx[]>([])
  const [viewer,setViewer]=useState(false)
  const [tab,setTab]=useState<'all'|'owed_to_me'|'i_owe'|'profile'>('all')
  const [search,setSearch]=useState(''), [selected,setSelected]=useState<string|null>(null)
  const [modal,setModal]=useState<'party'|'debt'|'payment'|'edit_tx'|'share'|null>(null)
  const [editingTx, setEditingTx] = useState<Tx|null>(null)
  const [keepHistory, setKeepHistory] = useState(true)
  const [busy,setBusy]=useState(false), [error,setError]=useState('')
  const [email,setEmail]=useState(''), [password,setPassword]=useState(''), [authMode,setAuthMode]=useState<'signin'|'signup'>('signin')
  const [partyName,setPartyName]=useState(''), [phone,setPhone]=useState(''), [direction,setDirection]=useState<'owed_to_me'|'i_owe'>('owed_to_me')
  const [amount,setAmount]=useState(''), [description,setDescription]=useState(''), [txDate,setTxDate]=useState(() => toLocalInputValue())
  const [toast,setToast]=useState('')

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('debtbook-theme', theme)
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#000000' : '#f8fafc')
  }, [theme])

  useEffect(() => {
    localStorage.setItem('debtbook-show-cleared', String(showCleared))
  }, [showCleared])

  function saveShopName() {
    const clean = shopDraft.trim() || 'My Shop'
    setShopName(clean)
    setShopDraft(clean)
    localStorage.setItem('debtbook-shop-name', clean)
    notify('Shop name updated')
  }

  const notify=(s:string)=>{setToast(s);window.setTimeout(()=>setToast(''),3000)}

  async function load(u= user){
    if(!supabase||!u)return
    const {data:p,error:pe}=await supabase.from('debt_parties').select('*').order('created_at',{ascending:false})
    if(pe){setError(pe.message);return}
    const {data:t,error:te}=await supabase.from('debt_transactions').select('*').order('occurred_at',{ascending:true})
    if(te){setError(te.message);return}
    setParties((p||[]) as Party[]);setTxs((t||[]) as Tx[])
    await supabase.from('debt_viewers').select('id').limit(1)
    const owns=(p||[]).some((x:any)=>x.owner_id===u.id)
    setViewer(!owns && (p||[]).length>0)
  }

  useEffect(()=>{if(!supabase){setSessionReady(true);return}
    supabase.auth.getSession().then(({data})=>{setUser(data.session?.user??null);setSessionReady(true);if(data.session?.user)load(data.session.user)})
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_e,s)=>{setUser(s?.user??null);if(s?.user)load(s.user);else{setParties([]);setTxs([])}})
    return ()=>subscription.unsubscribe()
  },[])

  const balances=useMemo(()=>Object.fromEntries(parties.map(p=>[p.id,txs.filter(t=>t.party_id===p.id).reduce((v,t)=>v+(t.kind==='debt'?Number(t.amount):-Number(t.amount)),0)])),[parties,txs])

  // Amount paid/settled per party so cleared accounts show the amount paid as the main figure
  const settledTotals=useMemo(()=>Object.fromEntries(parties.map(p=>{
    const partyTxs = txs.filter(t=>t.party_id===p.id)
    const totalPayments = partyTxs.filter(t=>t.kind==='payment').reduce((v,t)=>v+Number(t.amount),0)
    const totalDebts = partyTxs.filter(t=>t.kind==='debt').reduce((v,t)=>v+Number(t.amount),0)
    return [p.id, totalPayments > 0 ? totalPayments : totalDebts]
  })),[parties,txs])

  // Unique remembered client & supplier profiles (by name + phone)
  const savedProfiles = useMemo(() => {
    const map = new Map<string, Party>()
    for (const p of parties) {
      const keyStr = `${p.name.trim().toLowerCase()}|${(p.phone || '').trim()}`
      if (!map.has(keyStr)) map.set(keyStr, p)
    }
    return Array.from(map.values())
  }, [parties])

  const totals=useMemo(()=>parties.reduce((a,p)=>{const b=Number(balances[p.id]||0);if(p.direction==='owed_to_me')a.in+=b;else a.out+=b;return a},{in:0,out:0}),[parties,balances])

  const filtered=parties.filter(p=>{
    const matchesTab = tab==='all' || p.direction===tab
    const matchesSearch = (`${p.name} ${p.phone||''}`).toLowerCase().includes(search.toLowerCase())
    const b = Number(balances[p.id]||0)
    const matchesCleared = showCleared || b > 0
    return matchesTab && matchesSearch && matchesCleared
  })

  const active=parties.find(p=>p.id===selected)||null
  const activeTx=active?txs.filter(t=>t.party_id===active.id):[]
  const activeBalance=active?Number(balances[active.id]||0):0
  const activeSettled=active?Number(settledTotals[active.id]||0):0
  const tabCount = parties.filter(p => tab === 'all' || p.direction === tab).length

  function openNewTx(kind: 'debt' | 'payment') {
    setEditingTx(null)
    setAmount('')
    setDescription('')
    setTxDate(toLocalInputValue())
    setError('')
    setModal(kind)
  }

  function openEditTx(tx: Tx) {
    setEditingTx(tx)
    setAmount(String(tx.amount))
    setDescription(tx.description)
    setTxDate(toLocalInputValue(tx.occurred_at))
    setKeepHistory(true)
    setError('')
    setModal('edit_tx')
  }

  function applySavedProfile(profile: Party) {
    setPartyName(profile.name)
    setPhone(profile.phone || '')
    setDirection(profile.direction)
  }

  async function signIn(e:React.FormEvent){e.preventDefault();if(!supabase)return;setBusy(true);setError('');const fn=authMode==='signin'?supabase.auth.signInWithPassword({email,password}):supabase.auth.signUp({email,password});const {error}=await fn;if(error)setError(error.message);else notify(authMode==='signin'?'Signed in':'Account created. Check your email if confirmation is enabled.');setBusy(false)}
  async function signOut(){await supabase?.auth.signOut();setUser(null);setTab('all')}

  async function createParty(e:React.FormEvent){
    e.preventDefault();if(!supabase||!user)return;setBusy(true)
    const {data,error}=await supabase.from('debt_parties').insert({owner_id:user.id,name:partyName.trim(),phone:phone.trim()||null,direction}).select().single()
    if(error)setError(error.message)
    else{setParties([data as Party,...parties]);setSelected(data.id);setModal(null);setPartyName('');setPhone('');notify('Account created')}
    setBusy(false)
  }

  async function saveTransaction(e:React.FormEvent){
    e.preventDefault()
    if(!supabase||!user||!active)return
    const value=Number(amount)
    if(!Number.isFinite(value)||value<=0){setError('Enter an amount greater than zero.');return}
    const isoDate = txDate ? new Date(txDate).toISOString() : new Date().toISOString()
    setBusy(true);setError('')

    if (modal === 'edit_tx' && editingTx) {
      let nextDesc = description.trim() || editingTx.description
      const oldAmount = Number(editingTx.amount)
      const oldDateStr = toLocalInputValue(editingTx.occurred_at)
      const dateChanged = Boolean(txDate && txDate !== oldDateStr)
      const amountChanged = oldAmount !== value

      if (keepHistory && (amountChanged || dateChanged)) {
        const stamp = new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium', timeZone: 'Africa/Nairobi' }).format(new Date())
        const notes: string[] = []
        if (amountChanged) notes.push(`Amount from ${money(oldAmount)}`)
        if (dateChanged) notes.push(`Date from ${dateTime(editingTx.occurred_at)}`)
        nextDesc = `${nextDesc} [Adjusted ${notes.join(' & ')} on ${stamp}]`
      }

      const {data,error}=await supabase
        .from('debt_transactions')
        .update({ amount: value, description: nextDesc, occurred_at: isoDate })
        .eq('id', editingTx.id)
        .select()
        .single()
      if(error) setError(error.message)
      else {
        setTxs(txs.map(t => t.id === editingTx.id ? (data as Tx) : t).sort((a,b)=>a.occurred_at.localeCompare(b.occurred_at)))
        setModal(null);setEditingTx(null);setAmount('');setDescription('')
        notify('Record updated')
      }
    } else {
      const {data,error}=await supabase.from('debt_transactions').insert({
        owner_id:active.owner_id,
        party_id:active.id,
        kind:modal==='payment'?'payment':'debt',
        amount:value,
        occurred_at: isoDate,
        description:description.trim()|| (modal==='payment'?'Payment received':'Additional items / purchase')
      }).select().single()
      if(error)setError(error.message)
      else{
        setTxs([...txs,data as Tx].sort((a,b)=>a.occurred_at.localeCompare(b.occurred_at)))
        setModal(null);setAmount('');setDescription('')
        notify(modal==='payment'?'Payment recorded':'Debt added to running balance')
      }
    }
    setBusy(false)
  }

  async function deleteTransaction(tx: Tx) {
    if (!supabase || viewer) return
    const ok = window.confirm(`Delete this ${tx.kind} of ${money(Number(tx.amount))}? This cannot be undone.`)
    if (!ok) return
    setBusy(true); setError('')
    const { error } = await supabase.from('debt_transactions').delete().eq('id', tx.id)
    if (error) setError(error.message)
    else {
      setTxs(txs.filter(t => t.id !== tx.id))
      if (editingTx?.id === tx.id) { setModal(null); setEditingTx(null) }
      notify('Entry deleted')
    }
    setBusy(false)
  }

  function receipt(p:Party, transactions:Tx[], balance:number){
    const doc=new jsPDF();doc.setFont('helvetica','bold');doc.setFontSize(20);doc.text(`${shopName.toUpperCase()} — STATEMENT`,16,20)
    doc.setFont('helvetica','normal');doc.setFontSize(10);doc.text('ACCOUNT STATEMENT',16,28)
    doc.text(`Name: ${p.name}`,16,42);doc.text(`Phone: ${p.phone||'Not provided'}`,16,49);doc.text(`Account type: ${p.direction==='owed_to_me'?'Customer owes you':'You owe supplier'}`,16,56)
    doc.text(`Generated: ${dateTime(new Date().toISOString())}`,16,63)
    let y=76;doc.setFont('helvetica','bold');doc.text('Date / time',16,y);doc.text('Details',65,y);doc.text('Type',137,y);doc.text('Amount',166,y,{align:'right'});y+=7;doc.setFont('helvetica','normal')
    transactions.forEach(t=>{if(y>270){doc.addPage();y=20}const lines=doc.splitTextToSize(t.description,66);doc.text(dateTime(t.occurred_at),16,y);doc.text(lines,65,y);doc.text(t.kind==='debt'?'Added':'Payment',137,y);doc.text(`${t.kind==='debt'?'+':'-'}${Number(t.amount).toLocaleString('en-KE')}`,190,y,{align:'right'});y+=Math.max(7,lines.length*5)})
    y+=10;doc.setFont('helvetica','bold')
    const isCleared = balance <= 0 && transactions.length > 0
    const figureLine = isCleared ? `Cleared amount: ${money(settledTotals[p.id]||0)}` : `Current balance: ${money(Math.max(0,balance))}`
    doc.text(figureLine,16,y);y+=8;doc.text(`Status: ${isCleared?'CLEARED':'OUTSTANDING'}`,16,y)
    doc.save(`Debtbook-${p.name.replace(/[^a-z0-9]/gi,'-')}-statement.pdf`)
  }

  function fullStatementPdf() {
    const doc = new jsPDF()
    doc.setFont('helvetica', 'bold'); doc.setFontSize(20)
    doc.text(`${shopName.toUpperCase()} — FULL LEDGER STATEMENT`, 16, 20)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10)
    doc.text(`Generated: ${dateTime(new Date().toISOString())}`, 16, 28)
    doc.text(`Owed to you: ${money(totals.in)}   |   You owe: ${money(totals.out)}   |   Net: ${money(totals.in - totals.out)}`, 16, 35)

    let y = 48
    parties.forEach(p => {
      if (y > 250) { doc.addPage(); y = 20 }
      const b = Number(balances[p.id] || 0)
      const pTxs = txs.filter(t => t.party_id === p.id)
      const isCleared = b <= 0 && pTxs.length > 0
      doc.setFont('helvetica', 'bold'); doc.setFontSize(12)
      doc.text(`${p.name} (${p.direction === 'owed_to_me' ? 'Customer' : 'Supplier'}${p.phone ? ` · ${p.phone}` : ''})`, 16, y)
      y += 5
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9)
      const balText = isCleared ? `CLEARED — Amount paid: ${money(settledTotals[p.id] || 0)}` : `OUTSTANDING — Balance: ${money(Math.max(0, b))}`
      doc.text(balText, 16, y)
      y += 6

      if (pTxs.length === 0) {
        doc.text('No transactions.', 20, y)
        y += 8
      } else {
        pTxs.forEach(t => {
          if (y > 272) { doc.addPage(); y = 20 }
          const descLines = doc.splitTextToSize(`${t.kind === 'debt' ? '+' : '-'}${money(Number(t.amount))} — ${t.description} (${dateTime(t.occurred_at)})`, 172)
          doc.text(descLines, 20, y)
          y += descLines.length * 4.5 + 2
        })
        y += 4
      }
    })

    doc.save(`Debtbook-${shopName.replace(/[^a-z0-9]/gi,'-')}-full-statement.pdf`)
    notify('Full statement PDF downloaded')
  }

  const ThemeToggle = () => (
    <button
      type="button"
      className="iconbtn"
      onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
      title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
      aria-label="Toggle color theme"
    >
      {theme === 'light' ? <Moon size={18}/> : <Sun size={18}/>}
    </button>
  )

  if(!supabase)return <main className="setup"><div className="brandmark"><DollarSign size={18}/></div><h1>Debtbook</h1><p className="muted">Your private running-debt ledger.</p><div className="panel"><h3>Connect your secure database</h3><p>Add your Supabase project URL and anon key to the <code>.env</code> file. Follow <b>SETUP.md</b> in this project, then restart the app.</p></div></main>
  if(!sessionReady)return <main className="center muted">Loading Debtbook…</main>
  if(!user)return (
    <main className="auth">
      <div className="authbox">
        <div className="authhead">
          <div className="brandmark"><DollarSign size={18}/></div>
          <ThemeToggle />
        </div>
        <h1>Debtbook</h1>
        <p className="muted">A private ledger for money owed and money owing.</p>
        <form onSubmit={signIn}>
          <label>Email<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label>
          <label>Password<input type="password" minLength={6} required value={password} onChange={e=>setPassword(e.target.value)}/></label>
          {error&&<p className="error">{error}</p>}
          <button className="primary" disabled={busy}>{busy?'Please wait…':authMode==='signin'?'Sign in':'Create account'}</button>
        </form>
        <button className="linkbtn" onClick={()=>{setAuthMode(authMode==='signin'?'signup':'signin');setError('')}}>{authMode==='signin'?'Create your account':'Already have an account? Sign in'}</button>
      </div>
    </main>
  )

  const hasEditChange = Boolean(
    modal === 'edit_tx' &&
    editingTx &&
    (Number(amount) !== Number(editingTx.amount) || (txDate && txDate !== toLocalInputValue(editingTx.occurred_at)))
  )

  return (
    <div className="app">
      <div className="topbar">
        <div className="brand">
          <span className="brandmark"><DollarSign size={18}/></span>
          <b>Debtbook</b>
        </div>
        <div className="topbar-actions">
          <ThemeToggle />
          <button
            type="button"
            className="avatarbtn"
            onClick={() => { setShopDraft(shopName); setTab(tab === 'profile' ? 'all' : 'profile') }}
            title="Profile & Settings"
            aria-label="Open Profile and Settings"
          >
            <div className="avatar">{shopName[0]?.toUpperCase() || 'S'}</div>
          </button>
        </div>
      </div>

      <main className="main">
        {tab === 'profile' ? (
          <>
            <header>
              <div>
                <div className="eyebrow">ACCOUNT & SHOP</div>
                <h1>Profile & Settings</h1>
              </div>
              <button className="secondary addtop" onClick={() => setTab('all')}>
                <ArrowLeft size={15}/> Back
              </button>
            </header>

            <div className="profile-hero">
              <div className="profile-avatar-lg">{shopName[0]?.toUpperCase() || 'S'}</div>
              <div className="profile-meta">
                <b>{shopName}</b>
                <span>{parties.length} accounts · {txs.length} transactions</span>
                <div className="badge">{viewer ? 'Read-only Viewer' : 'Shop Ledger'}</div>
              </div>
            </div>

            <h3>Business / Shop Name</h3>
            <div className="settings-card" style={{ marginTop: 10 }}>
              <div className="settings-row" style={{ display: 'block' }}>
                <label>
                  Shop or Business Name (shown on profile & PDFs)
                  <div className="shop-edit-row">
                    <input
                      value={shopDraft}
                      onChange={e => setShopDraft(e.target.value)}
                      placeholder="e.g. Wangari Auto Spares"
                    />
                    <button type="button" className="primary" onClick={saveShopName}>Save</button>
                  </div>
                </label>
              </div>
            </div>

            <h3>Statements & Data</h3>
            <div className="settings-card" style={{ marginTop: 10 }}>
              <div className="settings-row">
                <div>
                  <b>Full ledger statement</b>
                  <small>Download PDF with every account & transaction</small>
                </div>
                <button className="secondary" onClick={fullStatementPdf}>
                  <FileDown size={14}/> Full PDF
                </button>
              </div>
              <div className="settings-row">
                <div>
                  <b>Sync data</b>
                  <small>Reload latest records from Supabase</small>
                </div>
                <button className="secondary" onClick={() => { load(); notify('Data refreshed') }}>
                  <RefreshCw size={14}/> Sync
                </button>
              </div>
            </div>

            <h3>Preferences</h3>
            <div className="settings-card" style={{ marginTop: 10 }}>
           
